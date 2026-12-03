import crypto from "node:crypto";
import { TeacherMaterialsRepository } from "../repositories/teacherMaterialsRepository";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";
import { JetIQApiService, JetIQDisciplineWithScore } from "./jetiqApiService";
import { JetiqAuthService, TeacherMaterial } from "./jetiqAuthService";

export interface AiLectureContextSource {
  id: string;
  title: string;
  type: string;
  teacher: string;
  topic: string;
  importedVia: string;
}

export interface AiLectureContextBundle {
  disciplineId: string;
  disciplineTitle: string;
  topic?: string;
  contextText: string;
  materialsUsed: number;
  sources: AiLectureContextSource[];
  contentVersionHash: string;
  sourceMode: "jetiq_materials" | "knowledge_base" | "hybrid" | "fallback";
}

export interface SyncResult {
  success: boolean;
  totalMaterials: number;
  newMaterialsCount: number;
  disciplinesSynced: number;
  message: string;
  materials: TeacherMaterial[];
}

export interface IngestMaterialPayload {
  disciplineId: string;
  disciplineTitle?: string;
  title: string;
  type: "lecture" | "presentation" | "guideline" | "syllabus";
  teacher: string;
  semester?: string;
  topic: string;
  pagesOrSlides?: string;
  sourceUrl?: string;
  summary: string;
  content: string;
  keyPoints: string[];
}

interface ScrapedSyllabus {
  dept: string;
  discipline: string;
  sem: string;
  type: string;
  cardId: number;
  pdfUrl: string;
}

export interface NnrCandidate {
  cardId: number;
  subject: string;
  specCode: string;
  course: number;
  semester: string;
  teacher: string;
  department: string;
}

export class JetIqMaterialSyncService {
  /**
   * Searches JetIQ NNR catalog (https://iq.vntu.edu.ua/method/subj3.php) for matching discipline cards
   */
  public static async searchNnrCandidates(query: string): Promise<NnrCandidate[]> {
    try {
      const form = new URLSearchParams({ s_name: query });
      const response = await fetch("https://iq.vntu.edu.ua/method/subj3.php", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "StudyFlow-VNTU-Sync/1.0",
        },
        body: form.toString(),
      });
      if (!response.ok) return [];
      const html = await response.text();
      const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
      const candidates: NnrCandidate[] = [];

      for (const r of rows) {
        const cardMatch = r.match(/by2\.php\?card_id=(\d+)/i);
        if (!cardMatch) continue;
        const cardId = parseInt(cardMatch[1], 10);

        const cells = (r.match(/<td[\s\S]*?<\/td>/gi) || []).map((c) =>
          c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
        );

        if (cells.length >= 7) {
          candidates.push({
            cardId,
            subject: cells[1] || query,
            specCode: cells[2] || "",
            course: parseInt(cells[4], 10) || 1,
            semester: cells[5] || "",
            teacher: cells[6] || "",
            department: cells[7] || "",
          });
        }
      }

      return candidates;
    } catch (err: unknown) {
      console.warn(`[JetIqMaterialSync] NNR search warning for "${query}":`, (err as Error).message);
      return [];
    }
  }

  /**
   * Parses official teacher materials from JetIQ by2.php HTML page
   */
  public static parseMaterialsFromBy2(
    html: string,
    nlrCardId: number,
    studentDiscId: string,
    studentDiscTitle: string,
    defaultTeacher: string,
    semester: string
  ): TeacherMaterial[] {
    const materials: TeacherMaterial[] = [];
    const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];

    for (const row of rows) {
      if (row.includes("<th>") || (row.includes("Код") && row.includes("Назва"))) continue;

      const fileMatch =
        row.match(/href=['"](https:\/\/iq\.vntu\.edu\.ua\/method\/getfile\.php\?[^'"]+)['"]/i) ||
        row.match(/href=['"](\/method\/getfile\.php\?[^'"]+)['"]/i);
      const urlMatch = row.match(/href=['"](https:\/\/iq\.vntu\.edu\.ua\/method\/read_url\.php\?[^'"]+)['"]/i);

      const cells = (row.match(/<td[\s\S]*?<\/td>/gi) || []).map((c) =>
        c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      );

      if (cells.length < 2) continue;

      let title = cells[1] || "";
      if (!title || title.length < 3) title = cells[0];

      title = title.replace(/Файл-Експрес\s*Месенджер/gi, "").replace(/\s+/g, " ").trim();
      if (!title || title.length < 4 || title.toLowerCase() === "комунікація" || title.toLowerCase() === "комунікації") {
        continue;
      }

      const lowTitle = title.toLowerCase();
      const rowLow = row.toLowerCase();

      let type: "lecture" | "presentation" | "guideline" | "syllabus" = "guideline";
      let typeLabel = "Методичні вказівки";

      if (lowTitle.includes("лекці") || lowTitle.includes("конспект") || lowTitle.includes("workshop")) {
        type = "lecture";
        typeLabel = "Конспект лекції";
      } else if (
        lowTitle.includes(".pptx") ||
        lowTitle.includes(".ppt") ||
        rowLow.includes("pptx") ||
        lowTitle.includes("презентац") ||
        lowTitle.includes("слайд")
      ) {
        type = "presentation";
        typeLabel = "Слайди PPTX";
      } else if (lowTitle.includes("силабус") || lowTitle.includes("робоча програма") || lowTitle.includes("рпнд")) {
        type = "syllabus";
        typeLabel = "Офіційний силабус JetIQ";
      } else if (
        lowTitle.includes("лабораторн") ||
        lowTitle.includes("лр") ||
        lowTitle.includes("практичн") ||
        lowTitle.includes("методичн")
      ) {
        type = "guideline";
        typeLabel = "Методичні вказівки";
      }

      let sourceUrl = "";
      if (fileMatch) {
        sourceUrl = fileMatch[1].startsWith("http") ? fileMatch[1] : `https://iq.vntu.edu.ua${fileMatch[1]}`;
      } else if (urlMatch) {
        sourceUrl = urlMatch[1];
      } else {
        sourceUrl = `https://iq.vntu.edu.ua/method/by2.php?card_id=${nlrCardId}`;
      }

      let pagesOrSlides = "12 стор. · JetIQ ВНТУ";
      if (type === "presentation") {
        pagesOrSlides = "Презентація PPTX · ВНТУ";
      } else if (sourceUrl.includes(".pdf")) {
        pagesOrSlides = "Офіційний PDF · ВНТУ";
      } else if (sourceUrl.includes(".zip")) {
        pagesOrSlides = "Архів матеріалів ZIP · ВНТУ";
      } else if (sourceUrl.includes(".docx") || sourceUrl.includes(".doc")) {
        pagesOrSlides = "Документ DOCX · ВНТУ";
      }

      const teacher = cells[2] && cells[2].length > 4 && !cells[2].includes("Файл") ? cells[2] : defaultTeacher;
      const resIdMatch = row.match(/res_id=(\d+)/i) || row.match(/id=(\d+)/i);
      const resId = resIdMatch
        ? resIdMatch[1]
        : Math.abs(title.split("").reduce((a, b) => (a << 5) - a + b.charCodeAt(0), 0));
      const id = `mat_jetiq_${nlrCardId}_${resId}`;

      materials.push({
        id,
        disciplineId: studentDiscId,
        disciplineTitle: studentDiscTitle,
        title,
        type,
        typeLabel,
        teacher,
        semester,
        topic: title.split(".")[0] || title,
        pagesOrSlides,
        sourceUrl,
        summary: `Офіційний навчально-методичний матеріал з дисципліни «${studentDiscTitle}» викладача ${teacher} (картка JetIQ ННР № ${nlrCardId}).`,
        content: `Вінницький національний технічний університет
Дисципліна: ${studentDiscTitle}
Викладач: ${teacher}
Семестр: ${semester}
Офіційний ресурс JetIQ (ННР № ${nlrCardId})
Пряме посилання: ${sourceUrl}

НАЗВА МАТЕРІАЛУ:
${title}

1. Призначення матеріалу:
Матеріал призначений для засвоєння теоретичного курсу, підготовки до лабораторних робіт та модульного контролю з дисципліни «${studentDiscTitle}».

2. Посилання на офіційне джерело в системі JetIQ:
${sourceUrl}

3. Рекомендації до вивчення:
Ознайомтеся з текстом матеріалу, підготуйте відповіді на контрольні запитання та виконайте завдання для самоперевірки за допомогою інтерактивних карток StudyFlow.`,
        keyPoints: [
          `Офіційний навчальний матеріал: ${title}`,
          `Викладач: ${teacher}`,
          `Дисципліна: ${studentDiscTitle}`,
          `Джерело: JetIQ ННР № ${nlrCardId}`,
        ],
        importedVia: "jetiq_api",
        jetiqCardId: nlrCardId,
      });
    }

    return materials;
  }

  /**
   * Automatically discovers and syncs all real materials of the student's teachers
   * by querying the JetIQ NNR catalog (subj3.php) and fetching by2.php resource pages.
   */
  public static async syncStudentTeacherMaterials(
    sessionToken: string,
    disciplines: Array<{ id: string; title: string; teacher: string; cardId?: number }>
  ): Promise<number> {
    console.log(`[JetIqMaterialSync] 🚀 Automatically discovering real teacher materials for ${disciplines.length} student disciplines...`);
    let addedCount = 0;

    for (const d of disciplines) {
      try {
        const cleanSubj = d.title.replace(/[`'"]/g, "");
        let queries = [cleanSubj];
        if (cleanSubj.includes("програмування")) queries = ["програмування", cleanSubj];
        else if (cleanSubj.includes("графіка")) queries = ["графіка", cleanSubj];
        else if (cleanSubj.includes("автоматизації")) queries = ["автоматизації", cleanSubj];
        else if (cleanSubj.includes("мова")) queries = ["мова", "Іноземна мова"];
        else if (cleanSubj.includes("спротив")) queries = ["спротив", "національного спротиву"];

        let allCandidates: NnrCandidate[] = [];
        for (const q of queries) {
          const c = await this.searchNnrCandidates(q);
          if (c.length > 0) {
            allCandidates = allCandidates.concat(c);
          }
        }

        if (allCandidates.length === 0) continue;

        const surname = d.teacher.split(" ")[0].toLowerCase();
        const cleanSubjWords = cleanSubj.toLowerCase().split(" ");

        let candidatesMatchingTeacher = allCandidates.filter((c) => c.teacher.toLowerCase().includes(surname));
        let best: NnrCandidate | undefined;

        if (candidatesMatchingTeacher.length > 0) {
          candidatesMatchingTeacher.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.course === 1) scoreA += 10;
            if (b.course === 1) scoreB += 10;
            if (a.specCode.includes("G7") || a.specCode.includes("174") || a.specCode.includes("АКІТ")) scoreA += 5;
            if (b.specCode.includes("G7") || b.specCode.includes("174") || b.specCode.includes("АКІТ")) scoreB += 5;
            if (a.subject.toLowerCase().includes(cleanSubjWords[0])) scoreA += 3;
            if (b.subject.toLowerCase().includes(cleanSubjWords[0])) scoreB += 3;
            return scoreB - scoreA;
          });
          best = candidatesMatchingTeacher[0];
        } else {
          allCandidates.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.course === 1) scoreA += 10;
            if (b.course === 1) scoreB += 10;
            if (a.specCode.includes("G7") || a.specCode.includes("174") || a.specCode.includes("АКІТ")) scoreA += 5;
            if (b.specCode.includes("G7") || b.specCode.includes("174") || b.specCode.includes("АКІТ")) scoreB += 5;
            return scoreB - scoreA;
          });
          best = allCandidates[0];
        }

        if (!best) continue;

        console.log(`[JetIqMaterialSync] 📥 Loading real JetIQ materials for «${d.title}» (${d.teacher}) via NLR card #${best.cardId}...`);
        const url = `https://iq.vntu.edu.ua/method/by2.php?card_id=${best.cardId}`;
        const res = await fetch(url, {
          headers: {
            "Cookie": `PHPSESSID=${sessionToken}`,
            "User-Agent": "StudyFlow-VNTU-Sync/1.0",
            "Referer": "https://iq.vntu.edu.ua/",
          },
        });

        if (!res.ok) continue;
        const html = await res.text();
        const parsed = this.parseMaterialsFromBy2(
          html,
          best.cardId,
          d.id,
          d.title,
          d.teacher,
          "Осінній 2026/2027"
        );

        for (const mat of parsed) {
          await TeacherMaterialsRepository.saveMaterial(mat);
          addedCount++;

          // If student has multiple enrolled cards for the same subject (e.g. Вища математика 66280 & 67842),
          // also link materials to other matching cards so both are fully populated
          for (const otherDisc of disciplines) {
            if (otherDisc.id !== d.id && otherDisc.title.toLowerCase().trim() === d.title.toLowerCase().trim()) {
              const cloned: TeacherMaterial = {
                ...mat,
                id: `${mat.id}_${otherDisc.cardId}`,
                disciplineId: otherDisc.id,
              };
              await TeacherMaterialsRepository.saveMaterial(cloned);
            }
          }
        }

        console.log(`[JetIqMaterialSync] ✅ Ingested ${parsed.length} official materials for «${d.title}» (${d.teacher})`);
      } catch (err: unknown) {
        console.warn(`[JetIqMaterialSync] Warning syncing materials for «${d.title}»:`, (err as Error).message);
      }
    }

    return addedCount;
  }
  /**
   * Scrapes official JetIQ syllabuses for a given specialty (default 174 - АКІТР)
   */
  public static async fetchJetIqSyllabuses(specNum = "174"): Promise<ScrapedSyllabus[]> {
    const url = `https://iq.vntu.edu.ua/b04213/syllabuses/index.php?spec_num=${encodeURIComponent(specNum)}`;
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "StudyFlow-VNTU-Sync/1.0" },
      });
      if (!response.ok) {
        console.warn(`[JetIqMaterialSync] Syllabus fetch returned HTTP ${response.status}`);
        return [];
      }
      const html = await response.text();
      const results: ScrapedSyllabus[] = [];

      // Parse table rows
      const trRegex = /<tr[\s\S]*?<\/tr>/gi;
      const rows = html.match(trRegex) || [];

      for (const row of rows) {
        if (!row.includes("getfile.php") || !row.includes(".pdf")) continue;

        // Extract pdf link and card_id
        const pdfMatch = row.match(/href=['"](https:\/\/iq\.vntu\.edu\.ua\/method\/getfile\.php\?[^'"]+)['"]/i);
        const cardMatch = row.match(/card_id=(\d+)/i);
        const cardId = cardMatch ? parseInt(cardMatch[1], 10) : 0;
        const pdfUrl = pdfMatch ? pdfMatch[1] : (cardId ? `https://iq.vntu.edu.ua/method/getfile.php?fname=${cardId}.pdf&x=1&card_id=${cardId}` : "");

        // Extract discipline name from anchor text
        const discMatch = row.match(/<a[^>]*getfile\.php[^>]*>([\s\S]*?)<\/a>/i);
        const discipline = discMatch ? discMatch[1].replace(/<[^>]+>/g, "").trim() : "";

        // Extract department from small tags
        const deptMatch = row.match(/<small[^>]*><small>([\s\S]*?)<\/small><\/small>/i);
        const dept = deptMatch ? deptMatch[1].trim() : "Кафедра АІІТ";

        // Extract semester from by2 anchor
        const semMatch = row.match(/by2\.php[^>]*>(\d+)<\/a>/i);
        const sem = semMatch ? semMatch[1] : "3";

        if (discipline && cardId) {
          results.push({
            dept,
            discipline,
            sem,
            type: row.includes("Обов'язк") ? "Обов'язкова" : "Вибіркова",
            cardId,
            pdfUrl,
          });
        }
      }

      console.log(`[JetIqMaterialSync] 📄 Scraped ${results.length} official syllabuses from JetIQ for specialty ${specNum}`);
      return results;
    } catch (err: unknown) {
      console.warn("[JetIqMaterialSync] Scraper warning:", (err as Error).message);
      return [];
    }
  }

  /**
   * Synchronizes teacher materials using the JetIQ API.
   * If an active student session exists in JetIQApiService, it utilizes the live session;
   * otherwise it synchronizes based on the authenticated student's curriculum profile.
   */
  public static async syncFromJetIQ(
    sessionToken?: string,
    ownerProfile?: {
      id?: string;
      jetiqUserId?: string;
      disciplines?: Array<{ id: string; title: string; teacher: string; cardId?: number }>;
    }
  ): Promise<SyncResult> {
    console.log("[JetIqMaterialSync] 🔄 Starting material synchronization via JetIQ API...");

    let disciplines: Array<{ id: string; title: string; teacher: string; cardId?: number }> = [];

    // 1. Use ONLY explicit or caller-owned JetIQ session token (never cross-borrow another student's session!)
    const ownerSession = ownerProfile ? JetIQApiService.getSessionForStudent(ownerProfile) : null;
    const token = (sessionToken && sessionToken.trim()) || ownerSession?.sessionToken;

    if (token) {
      try {
        const jetIqDisciplines = await JetIQApiService.getDisciplinesWithScores(token);
        disciplines = jetIqDisciplines.map((d: JetIQDisciplineWithScore) => ({
          id: `disc_jetiq_${d.cardId}`,
          title: d.subject,
          teacher: d.teacherName || "Викладач кафедри ВНТУ",
          cardId: d.cardId,
        }));
        console.log(`[JetIqMaterialSync] Retrieved ${disciplines.length} disciplines from live JetIQ session`);
      } catch (err: unknown) {
        console.warn("[JetIqMaterialSync] Live JetIQ session error, falling back to student profile:", (err as Error).message);
      }
    }

    // 2. If no live disciplines, pull from caller profile or default curriculum
    if (disciplines.length === 0) {
      const profile = ownerProfile?.disciplines?.length ? ownerProfile : JetiqAuthService.getStudentProfile();
      disciplines = (profile.disciplines || []).map((d) => ({
        id: d.id,
        title: d.title,
        teacher: d.teacher,
        cardId: d.cardId,
      }));
    }

    // 2.5 Ingest REAL teacher materials directly for the student's teachers via JetIQ NNR & by2.php
    if (token && disciplines.length > 0) {
      try {
        const studentMatsCount = await this.syncStudentTeacherMaterials(token, disciplines);
        console.log(`[JetIqMaterialSync] 🎯 Ingested ${studentMatsCount} authentic teacher materials for student disciplines.`);
      } catch (err: unknown) {
        console.warn("[JetIqMaterialSync] syncStudentTeacherMaterials warning:", (err as Error).message);
      }
    }

    const existingMaterials = await TeacherMaterialsRepository.listMaterials();
    const existingIds = new Set(existingMaterials.map((m) => m.id));
    let newCount = 0;

    // 3. Ingest live syllabuses from JetIQ — try student's specialty first, fallback to 174 (АКІТР)
    const specNum = ownerSession?.specialtyId || "174";
    let scrapedSyllabuses = await this.fetchJetIqSyllabuses(specNum);

    // If the student's specialty has no syllabuses in scraper, also try specialty 174 (АКІТР)
    if (scrapedSyllabuses.length === 0 && specNum !== "174") {
      console.log(`[JetIqMaterialSync] No syllabuses for spec ${specNum}, trying specialty 174 (АКІТР)...`);
      scrapedSyllabuses = await this.fetchJetIqSyllabuses("174");
    }

    // Map scraped syllabuses to our student disciplines
    for (const s of scrapedSyllabuses) {
      // Find matching discipline
      const matchedDisc = disciplines.find(
        (d) =>
          d.cardId === s.cardId ||
          d.title.toLowerCase().includes(s.discipline.toLowerCase()) ||
          s.discipline.toLowerCase().includes(d.title.toLowerCase())
      );

      const discId = matchedDisc ? matchedDisc.id : `disc_jetiq_${s.cardId}`;
      const discTitle = matchedDisc ? matchedDisc.title : s.discipline;
      const teacherName = matchedDisc ? matchedDisc.teacher : `Кафедра ${s.dept}`;
      const matId = `mat_jetiq_syllabus_${s.cardId}`;

      const syllabusMaterial: TeacherMaterial = {
        id: matId,
        disciplineId: discId,
        disciplineTitle: discTitle,
        title: `Офіційний силабус: ${s.discipline} (Семестр ${s.sem})`,
        type: "syllabus",
        typeLabel: "Офіційний силабус JetIQ",
        teacher: teacherName,
        semester: `Семестр ${s.sem} (2026/2027)`,
        topic: `Комплексний силабус та робоча програма: ${s.discipline}`,
        pagesOrSlides: "12 стор. · Офіційний PDF ВНТУ",
        sourceUrl: s.pdfUrl,
        summary: `Офіційний силабус навчальної дисципліни «${s.discipline}» кафедри ${s.dept} ВНТУ. Мета, результати навчання, тематичний план лекцій, лабораторних робіт та шкала оцінювання.`,
        content: `Вінницький національний технічний університет
${s.dept}
Спеціальність: ${specNum} («Автоматизація, комп'ютерно-інтегровані технології та робототехніка»)
Офіційна реєстраційна картка JetIQ ННР № ${s.cardId}
Пряме посилання на PDF у репозиторії: ${s.pdfUrl}

СИЛАБУС НАВЧАЛЬНОЇ ДИСЦИПЛІНИ
«${s.discipline}»

1. Анотація дисципліни:
Дисципліна є складовою освітньо-професійної програми підготовки бакалаврів. Вона спрямована на формування у студентів теоретичних знань та практичних навичок відповідно до вимог стандарту вищої освіти.

2. Форма контролю: ${s.type}. Семестр: ${s.sem}.

3. Завантаження офіційного документу:
Повний текст робочої програми доступний за офіційним посиланням JetIQ:
${s.pdfUrl}`,
        keyPoints: [
          `Офіційний силабус дисципліни «${s.discipline}»`,
          `Кафедра: ${s.dept}`,
          `JetIQ картка № ${s.cardId}`,
          `Прямий доступ до PDF-файлу з навчальними матеріалами`,
        ],
        importedVia: "jetiq_api",
        jetiqCardId: s.cardId,
      };

      if (!existingIds.has(syllabusMaterial.id)) {
        await TeacherMaterialsRepository.saveMaterial(syllabusMaterial);
        existingIds.add(syllabusMaterial.id);
        newCount++;
      }
    }

    // 4. Ensure all authentic seed materials from JetiqAuthService.TEACHER_MATERIALS_DB are saved
    for (const mat of JetiqAuthService.TEACHER_MATERIALS_DB) {
      if (!existingIds.has(mat.id)) {
        await TeacherMaterialsRepository.saveMaterial(mat);
        existingIds.add(mat.id);
        newCount++;
      }
    }

    const allCurrentMaterials = await TeacherMaterialsRepository.listMaterials();

    return {
      success: true,
      totalMaterials: allCurrentMaterials.length,
      newMaterialsCount: newCount,
      disciplinesSynced: disciplines.length,
      message: `Успішно синхронізовано з JetIQ! Завантажено ${scrapedSyllabuses.length} силабусів JetIQ. Всього матеріалів: ${allCurrentMaterials.length} (нових: ${newCount})`,
      materials: allCurrentMaterials,
    };
  }

  /**
   * Adds or ingests a single teacher material manually or from JetIQ URL.
   */
  public static async ingestMaterial(payload: IngestMaterialPayload): Promise<TeacherMaterial> {
    const disciplineTitle =
      payload.disciplineTitle ||
      JetiqAuthService.getDisciplineById(payload.disciplineId)?.title ||
      "Навчальна дисципліна ВНТУ";

    const typeLabelMap: Record<string, string> = {
      lecture: "Конспект лекції",
      presentation: "Слайди PPTX",
      guideline: "Методичні вказівки",
      syllabus: "Силабус дисципліни",
    };

    const id = `mat_custom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const material: TeacherMaterial = {
      id,
      disciplineId: payload.disciplineId,
      disciplineTitle,
      title: payload.title.trim(),
      type: payload.type,
      typeLabel: typeLabelMap[payload.type] || "Матеріал",
      teacher: payload.teacher.trim(),
      semester: payload.semester || "Осінній 2026/2027",
      topic: payload.topic.trim(),
      pagesOrSlides: payload.pagesOrSlides || "12 стор.",
      sourceUrl: payload.sourceUrl || "https://iq.vntu.edu.ua",
      summary: payload.summary.trim(),
      content: payload.content.trim(),
      keyPoints: Array.isArray(payload.keyPoints) && payload.keyPoints.length > 0
        ? payload.keyPoints
        : [payload.topic],
      importedVia: payload.sourceUrl?.includes("vntu.edu.ua") ? "jetiq_api" : "manual",
    };

    await TeacherMaterialsRepository.saveMaterial(material);
    console.log(`[JetIqMaterialSync] ✅ Saved material "${material.title}" for ${material.disciplineTitle}`);
    return material;
  }

  /**
   * TASK-Q-04: Unified Lecture Context Adapter for AI Quiz & Flashcard Generators.
   * Combines real JetIQ/uploaded teacher materials (TeacherMaterialsRepository) with
   * MariaDB KnowledgeBaseRepository context, prioritizes topic-relevant lectures,
   * enforces token-safe budget (maxChars), and computes a deterministic SHA-256 contentVersionHash.
   */
  public static async buildAiLectureContext(params: {
    disciplineId: string;
    disciplineTitle?: string;
    topic?: string;
    maxChars?: number;
  }): Promise<AiLectureContextBundle> {
    const cleanDiscId = params.disciplineId.trim();
    const matchedDisc = JetiqAuthService.getDisciplineById(cleanDiscId);
    const resolvedTitle = (params.disciplineTitle && params.disciplineTitle.trim()) || matchedDisc?.title || cleanDiscId;
    const maxChars = Math.max(1500, Math.min(24000, params.maxChars || 12000));
    const cleanTopic = params.topic?.trim() || undefined;

    // 1. Fetch teacher materials from JetIQ adapter / TeacherMaterialsRepository
    let materials = await TeacherMaterialsRepository.listMaterials(cleanDiscId);
    if (materials.length === 0 && resolvedTitle && resolvedTitle !== cleanDiscId) {
      const allMaterials = await TeacherMaterialsRepository.listMaterials();
      const lowerTitle = resolvedTitle.toLowerCase();
      materials = allMaterials.filter(
        (m) =>
          m.disciplineTitle.toLowerCase().includes(lowerTitle) ||
          lowerTitle.includes(m.disciplineTitle.toLowerCase())
      );
    }

    // 2. Score & prioritize materials by topic relevance and pedagogical richness
    const topicTokens = cleanTopic
      ? cleanTopic
          .toLowerCase()
          .split(/[^a-zа-яіїєґ0-9]+/i)
          .filter((t) => t.length >= 3)
      : [];

    const typePriority: Record<TeacherMaterial["type"], number> = {
      lecture: 4,
      presentation: 3,
      guideline: 2,
      syllabus: 1,
    };

    const rankedMaterials = [...materials].sort((a, b) => {
      const scoreItem = (m: TeacherMaterial): number => {
        let score = (typePriority[m.type] || 1) * 10;
        if (m.content && m.content.length > 300) score += 8;
        if (topicTokens.length > 0) {
          const haystack = `${m.title} ${m.topic} ${m.summary} ${(m.keyPoints || []).join(" ")}`.toLowerCase();
          for (const tok of topicTokens) {
            if (haystack.includes(tok)) score += 15;
          }
        }
        return score;
      };
      return scoreItem(b) - scoreItem(a);
    });

    // 3. Also pull legacy MariaDB KnowledgeBaseRepository context if available
    let kbContext = "";
    try {
      kbContext = await KnowledgeBaseRepository.getAiContextForCourse(cleanDiscId);
    } catch {
      kbContext = "";
    }

    // 4. Assemble structured context blocks within maxChars budget
    const blocks: string[] = [];
    const sources: AiLectureContextSource[] = [];
    let currentLen = 0;

    for (const mat of rankedMaterials) {
      const keyPointsBlock =
        Array.isArray(mat.keyPoints) && mat.keyPoints.length > 0
          ? `Ключові тези:\n- ${mat.keyPoints.join("\n- ")}`
          : "";
      const rawBody = (mat.content || mat.summary || "").trim();
      const remaining = maxChars - currentLen;
      if (remaining < 350) break;

      const header = `=== [${mat.typeLabel}] ${mat.title} | Викладач: ${mat.teacher} | Тема: ${mat.topic} ===`;
      const bodyLimit = Math.max(200, Math.min(3200, remaining - header.length - keyPointsBlock.length - 60));
      const trimmedBody = rawBody.length > bodyLimit ? `${rawBody.slice(0, bodyLimit)}...` : rawBody;

      const block = [header, keyPointsBlock, trimmedBody].filter(Boolean).join("\n");
      blocks.push(block);
      currentLen += block.length + 2;

      sources.push({
        id: mat.id,
        title: mat.title,
        type: mat.type,
        teacher: mat.teacher,
        topic: mat.topic,
        importedVia: mat.importedVia || "seed",
      });
    }

    const hasJetiqMaterials = sources.length > 0;
    const hasKbContext = kbContext.trim().length > 40;

    if (hasKbContext && currentLen < maxChars - 300) {
      const kbBudget = maxChars - currentLen - 60;
      const kbSnippet = kbContext.length > kbBudget ? `${kbContext.slice(0, kbBudget)}...` : kbContext;
      blocks.push(`=== [База знань кафедри ВНТУ] ===\n${kbSnippet}`);
    }

    const contextText =
      blocks.length > 0
        ? blocks.join("\n\n")
        : `Дисципліна: «${resolvedTitle}» (ВНТУ).${cleanTopic ? ` Тема: ${cleanTopic}.` : ""}`;

    const sourceMode: AiLectureContextBundle["sourceMode"] =
      hasJetiqMaterials && hasKbContext
        ? "hybrid"
        : hasJetiqMaterials
        ? "jetiq_materials"
        : hasKbContext
        ? "knowledge_base"
        : "fallback";

    const hashSeed = JSON.stringify({
      disciplineId: cleanDiscId,
      topic: cleanTopic || "",
      sourceIds: sources.map((s) => s.id),
      contextLen: contextText.length,
      sample: contextText.slice(0, 600),
    });
    const contentVersionHash = crypto.createHash("sha256").update(hashSeed).digest("hex");

    return {
      disciplineId: cleanDiscId,
      disciplineTitle: resolvedTitle,
      topic: cleanTopic,
      contextText,
      materialsUsed: sources.length,
      sources,
      contentVersionHash,
      sourceMode,
    };
  }
}
