import { TeacherMaterialsRepository } from "../repositories/teacherMaterialsRepository";
import { JetIQApiService, JetIQDisciplineWithScore } from "./jetiqApiService";
import { JetiqAuthService, TeacherMaterial } from "./jetiqAuthService";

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

export class JetIqMaterialSyncService {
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
  public static async syncFromJetIQ(sessionToken?: string): Promise<SyncResult> {
    console.log("[JetIqMaterialSync] 🔄 Starting material synchronization via JetIQ API...");

    let disciplines: Array<{ id: string; title: string; teacher: string; cardId?: number }> = [];

    // 1. Check if we have a real JetIQ session token
    const anySession = JetIQApiService.getAnyActiveSession();
    const token = sessionToken || anySession?.sessionToken;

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

    // 2. If no live disciplines, pull from current student profile (e.g. 1АКІТР-26б)
    if (disciplines.length === 0) {
      const profile = JetiqAuthService.getStudentProfile();
      disciplines = profile.disciplines.map((d) => ({
        id: d.id,
        title: d.title,
        teacher: d.teacher,
        cardId: d.cardId,
      }));
    }

    const existingMaterials = await TeacherMaterialsRepository.listMaterials();
    const existingIds = new Set(existingMaterials.map((m) => m.id));
    let newCount = 0;

    // 3. Ingest live syllabuses from JetIQ — try student's specialty first, fallback to 174 (АКІТР)
    const specNum = anySession?.specialtyId || "174";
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
}
