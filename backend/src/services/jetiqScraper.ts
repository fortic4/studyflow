import { JetiqRepository, Course, Lab } from "../repositories/jetiqRepository";
import { KnowledgeBaseRepository, Teacher, Lecture, Presentation } from "../repositories/knowledgeBaseRepository";

export interface JetIqSyncOptions {
  cookie?: string;
  baseUrl?: string;
  downloadFiles?: boolean;
}

export interface JetIqSyncResult {
  success: boolean;
  coursesCount: number;
  teachersCount: number;
  labsCount: number;
  lecturesCount: number;
  presentationsCount: number;
  warnings: string[];
}

/**
 * Intelligent scraper and synchronizer for VNTU JetIQ educational portal (https://jetiq.vntu.edu.ua).
 * Authenticates via session cookie (PHPSESSID), extracts teacher data, courses,
 * lecture outlines, and laboratory work guidelines into local MariaDB.
 */
export class JetiqScraper {
  private baseUrl: string;
  private sessionCookie: string;

  constructor(options?: JetIqSyncOptions) {
    this.baseUrl = (options?.baseUrl || process.env.JETIQ_API_BASE_URL || "https://jetiq.vntu.edu.ua").replace(/\/+$/, "");
    this.sessionCookie = (options?.cookie || process.env.JETIQ_COOKIE || process.env.JETIQ_API_KEY || "").trim();
  }

  /**
   * Cleans HTML markup into plain readable academic text.
   */
  private cleanHtml(html: string): string {
    return html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<\/li>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\n\s*\n\s*\n/g, "\n\n")
      .trim();
  }

  /**
   * Checks if provided session cookie is authenticated on JetIQ.
   */
  public async validateSession(): Promise<{ isValid: boolean; userName?: string; message: string }> {
    if (!this.sessionCookie || this.sessionCookie.includes("placeholder")) {
      return {
        isValid: false,
        message: "JETIQ_COOKIE не встановлено або містить плейсхолдер. Додайте PHPSESSID у .env або надішліть у запиті.",
      };
    }

    try {
      const response = await fetch(`${this.baseUrl}/`, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Cookie": this.sessionCookie.startsWith("PHPSESSID=") ? this.sessionCookie : `PHPSESSID=${this.sessionCookie}`,
        },
      });

      if (!response.ok) {
        return {
          isValid: false,
          message: `JetIQ повернув статус HTTP ${response.status}: ${response.statusText}`,
        };
      }

      const html = await response.text();

      // Check if redirected to login page or login form is present
      if (html.includes('name="auth"') || html.includes('id="login_form"') || html.includes("Вхід в систему")) {
        // If there's also a profile name, user is logged in
        const userMatch = html.match(/<span[^>]*class="user-name"[^>]*>([^<]+)<\/span>/i) ||
                          html.match(/<div[^>]*class="profile-name"[^>]*>([^<]+)<\/div>/i);
        if (userMatch) {
          return { isValid: true, userName: userMatch[1].trim(), message: "Авторизовано успішно" };
        }

        return {
          isValid: false,
          message: "Сесія JetIQ недійсна або термін дії куки закінчився. Будь ласка, оновіть PHPSESSID з браузера.",
        };
      }

      const nameMatch = html.match(/class="user(?:-name|name)"[^>]*>([^<]+)</i);
      const studentName = nameMatch ? nameMatch[1].trim() : "Студент ВНТУ";

      return {
        isValid: true,
        userName: studentName,
        message: `Сесія валідна. Користувач: ${studentName}`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Помилка зв'язку";
      return {
        isValid: false,
        message: `Неможливо з'єднатися з сервером JetIQ (${this.baseUrl}): ${msg}`,
      };
    }
  }

  /**
   * Scrapes courses and teachers from student dashboard.
   */
  public async scrapeCoursesAndTeachers(): Promise<{ courses: Course[]; teachers: Teacher[] }> {
    const courses: Course[] = [];
    const teachers: Teacher[] = [];

    const response = await fetch(`${this.baseUrl}/`, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Cookie": this.sessionCookie.startsWith("PHPSESSID=") ? this.sessionCookie : `PHPSESSID=${this.sessionCookie}`,
      },
    });

    if (!response.ok) {
      throw new Error(`JetIQ HTTP ${response.status}`);
    }

    const html = await response.text();

    // Regex match course links and teacher names in JetIQ markup
    const courseRegex = /<a[^>]*href=["'](?:\/)?(?:index\.php\?)?(?:view=discipline|sub=discip|discipline_id=)(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;

    while ((match = courseRegex.exec(html)) !== null) {
      const id = `jetiq-course-${match[1]}`;
      const rawTitle = this.cleanHtml(match[2]);
      if (rawTitle && rawTitle.length > 3 && !courses.some((c) => c.id === id)) {
        courses.push({
          id,
          title: rawTitle,
          teacher_name: "Викладач кафедри ВНТУ",
          semester: 1,
        });
      }
    }

    // Match teacher profiles if available on page
    const teacherRegex = /<a[^>]*href=["'](?:\/)?(?:index\.php\?)?(?:view=teacher|teacher_id=)(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    while ((match = teacherRegex.exec(html)) !== null) {
      const id = `jetiq-teacher-${match[1]}`;
      const name = this.cleanHtml(match[2]);
      if (name && name.length > 5 && !teachers.some((t) => t.id === id)) {
        teachers.push({
          id,
          full_name: name,
          department: "Кафедра ВНТУ",
          jetiq_profile_url: `${this.baseUrl}/index.php?view=teacher&teacher_id=${match[1]}`,
        });
      }
    }

    return { courses, teachers };
  }

  /**
   * Scrapes lectures and labs for a specific course page in JetIQ.
   */
  public async scrapeCourseDetails(courseId: string, courseTitle: string): Promise<{
    labs: Lab[];
    lectures: Lecture[];
    presentations: Presentation[];
  }> {
    const rawId = courseId.replace("jetiq-course-", "");
    const url = `${this.baseUrl}/index.php?view=discipline&discipline_id=${rawId}`;

    const labs: Lab[] = [];
    const lectures: Lecture[] = [];
    const presentations: Presentation[] = [];

    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          "Cookie": this.sessionCookie.startsWith("PHPSESSID=") ? this.sessionCookie : `PHPSESSID=${this.sessionCookie}`,
        },
      });

      if (!response.ok) return { labs, lectures, presentations };

      const html = await response.text();

      // 1. Extract Labs
      const labBlockRegex = /(?:Лабораторна(?:\s+робота)?\s*№?\s*(\d+)[\s\S]*?(?:Тема|Мета)?:?\s*([^<\n]+))/gi;
      let labMatch: RegExpExecArray | null;
      let labCounter = 1;

      while ((labMatch = labBlockRegex.exec(html)) !== null) {
        const num = parseInt(labMatch[1], 10) || labCounter++;
        const theme = this.cleanHtml(labMatch[2]) || `Лабораторна робота №${num} за курсом "${courseTitle}"`;
        labs.push({
          id: `${courseId}-lab-${num}`,
          course_id: courseId,
          lab_number: num,
          theme,
          goal: `Засвоїти практичні методи та виконати завдання лабораторної роботи №${num} за темою "${theme}".`,
          task_description: `Виконати індивідуальне завдання згідно з методичними вказівками кафедри ВНТУ.`,
        });
      }

      // 2. Extract Lectures
      const lectureBlockRegex = /(?:Лекція\s*№?\s*(\d+)[\s\S]*?(?:Тема)?:?\s*([^<\n]+))/gi;
      let lecMatch: RegExpExecArray | null;
      let lecCounter = 1;

      while ((lecMatch = lectureBlockRegex.exec(html)) !== null) {
        const num = parseInt(lecMatch[1], 10) || lecCounter++;
        const title = this.cleanHtml(lecMatch[2]) || `Лекція №${num}`;
        lectures.push({
          id: `${courseId}-lec-${num}`,
          course_id: courseId,
          lecture_number: num,
          title,
          summary: `Теоретичний конспект лекції №${num} з дисципліни "${courseTitle}".`,
          content: `Основні поняття, класифікація та архітектура за темою "${title}".`,
        });
      }

      // 3. Extract Presentations / Downloadable files
      const fileRegex = /<a[^>]*href=["']([^"']+\.(?:pdf|docx?|pptx?))["'][^>]*>([\s\S]*?)<\/a>/gi;
      let fileMatch: RegExpExecArray | null;
      let fileCounter = 1;

      while ((fileMatch = fileRegex.exec(html)) !== null) {
        const fileUrl = fileMatch[1].startsWith("http") ? fileMatch[1] : `${this.baseUrl}/${fileMatch[1].replace(/^\//, "")}`;
        const fileTitle = this.cleanHtml(fileMatch[2]) || `Матеріал #${fileCounter}`;
        const fileType = fileUrl.split(".").pop()?.toLowerCase() || "pdf";

        presentations.push({
          id: `${courseId}-pres-${fileCounter++}`,
          course_id: courseId,
          title: fileTitle,
          file_type: fileType,
          file_url: fileUrl,
          extracted_text: `Навчально-методичний матеріал "${fileTitle}" до курсу "${courseTitle}".`,
        });
      }
    } catch (e) {
      console.warn(`[JetIQ Scraper] Could not extract details for ${courseId}:`, e);
    }

    return { labs, lectures, presentations };
  }

  /**
   * Main orchestrator: synchronizes JetIQ materials into MariaDB.
   */
  public async syncAll(): Promise<JetIqSyncResult> {
    const result: JetIqSyncResult = {
      success: false,
      coursesCount: 0,
      teachersCount: 0,
      labsCount: 0,
      lecturesCount: 0,
      presentationsCount: 0,
      warnings: [],
    };

    const sessionCheck = await this.validateSession();
    if (!sessionCheck.isValid) {
      result.warnings.push(sessionCheck.message);
      return result;
    }

    try {
      console.log(`[JetIQ Sync] Starting synchronization for: ${sessionCheck.userName}...`);
      const { courses, teachers } = await this.scrapeCoursesAndTeachers();

      // Save teachers
      for (const t of teachers) {
        await KnowledgeBaseRepository.saveTeacher(t);
        result.teachersCount++;
      }

      // Save courses and deep scrape their materials
      for (const c of courses) {
        await JetiqRepository.saveCourse(c);
        result.coursesCount++;

        const details = await this.scrapeCourseDetails(c.id, c.title);

        for (const lab of details.labs) {
          await JetiqRepository.saveLab(lab);
          result.labsCount++;
        }

        for (const lec of details.lectures) {
          await KnowledgeBaseRepository.saveLecture(lec);
          result.lecturesCount++;
        }

        for (const pres of details.presentations) {
          await KnowledgeBaseRepository.savePresentation(pres);
          result.presentationsCount++;
        }
      }

      result.success = true;
      console.log(
        `[JetIQ Sync Completed] Courses: ${result.coursesCount}, Teachers: ${result.teachersCount}, Labs: ${result.labsCount}, Lectures: ${result.lecturesCount}`
      );
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Невідома помилка парсингу";
      result.warnings.push(`Помилка синхронізації: ${msg}`);
      return result;
    }
  }
}
