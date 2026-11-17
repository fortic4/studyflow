/**
 * JetIQ Student Mapping & Authentication Service
 * TASK-Q-01 / TASK-Q-03: Мапінг студента JetIQ за його ID до групи, курсу, предметів та балів
 */

export interface StudentDisciplineInfo {
  id: string;
  jetiqId: string;
  title: string;
  department: string;
  teacher: string;
  score: number;
  scoreSource: "jetiq" | "quiz_avg";
  isWeak: boolean;
  progressPercent: number;
  quizzesAvailableCount: number;
  weakTopics: string[];
}

export interface StudentProfile {
  id: string;
  jetiqUserId: string;
  displayName: string;
  groupName: string;
  courseNumber: number;
  semester: string;
  disciplines: StudentDisciplineInfo[];
}

export class JetiqAuthService {
  /**
   * Mock database of students and their assigned subjects in JetIQ
   * Includes real academic structure for VNTU group 1АКІТР-26б
   */
  private static readonly STUDENTS_DB: Record<string, Omit<StudentProfile, "disciplines">> = {
    "1akit_bilan": {
      id: "usr_bilan_01",
      jetiqUserId: "1akit_bilan",
      displayName: "Білан Андрій Дмитрович",
      groupName: "1АКІТР-26б",
      courseNumber: 3,
      semester: "Осінній 2026/2027",
    },
    "1akit_ivashyn": {
      id: "usr_ivashyn_02",
      jetiqUserId: "1akit_ivashyn",
      displayName: "Івашин Костянтин",
      groupName: "1АКІТР-26б",
      courseNumber: 3,
      semester: "Осінній 2026/2027",
    },
    "1akit_hulishevskyi": {
      id: "usr_hulishevskyi_03",
      jetiqUserId: "1akit_hulishevskyi",
      displayName: "Гулішевський Олексій Романович",
      groupName: "1АКІТР-26б",
      courseNumber: 3,
      semester: "Осінній 2026/2027",
    },
  };

  /**
   * Disciplines for 1АКІТР-26б with base scores
   */
  private static readonly DISCIPLINES_DB: StudentDisciplineInfo[] = [
    {
      id: "disc_networks",
      jetiqId: "vntu_aiit_networks_26",
      title: "Комп'ютерні мережі та телекомунікації",
      department: "Кафедра АІІТ",
      teacher: "доц. Паламарчук Є. А.",
      score: 58, // Слабкий предмет (< 60)
      scoreSource: "jetiq",
      isWeak: true,
      progressPercent: 58,
      quizzesAvailableCount: 3,
      weakTopics: ["Маршрутизація IPv4", "Протоколи TCP/UDP", "Модель OSI"],
    },
    {
      id: "disc_db",
      jetiqId: "vntu_aiit_db_26",
      title: "Бази даних та інформаційні системи",
      department: "Кафедра АІІТ",
      teacher: "доц. Петренко П. П.",
      score: 64, // Слабкий предмет (другий найнижчий)
      scoreSource: "jetiq",
      isWeak: true,
      progressPercent: 64,
      quizzesAvailableCount: 2,
      weakTopics: ["Нормалізація 3NF", "Індексація B-Tree", "Транзакції ACID"],
    },
    {
      id: "disc_os",
      jetiqId: "vntu_aiit_os_26",
      title: "Операційні системи та системне ПЗ",
      department: "Кафедра АІІТ",
      teacher: "проф. Сидоренко С. С.",
      score: 76,
      scoreSource: "jetiq",
      isWeak: false,
      progressPercent: 76,
      quizzesAvailableCount: 4,
      weakTopics: ["Віртуальна пам'ять", "Синхронізація процесів"],
    },
    {
      id: "disc_web",
      jetiqId: "vntu_aiit_web_26",
      title: "Веб-технології та веб-дизайн",
      department: "Кафедра АІІТ",
      teacher: "доц. Паламарчук Є. А.",
      score: 88,
      scoreSource: "jetiq",
      isWeak: false,
      progressPercent: 88,
      quizzesAvailableCount: 5,
      weakTopics: ["Асинхронний JavaScript"],
    },
    {
      id: "disc_arch",
      jetiqId: "vntu_aiit_arch_26",
      title: "Архітектура комп'ютерів",
      department: "Кафедра АІІТ",
      teacher: "доц. Ковальчук К. К.",
      score: 91,
      scoreSource: "jetiq",
      isWeak: false,
      progressPercent: 91,
      quizzesAvailableCount: 2,
      weakTopics: [],
    },
  ];

  /**
   * Resolves a student profile and their sorted subjects by JetIQ Student ID
   */
  public static getStudentProfile(studentId = "1akit_bilan"): StudentProfile {
    const rawStudent = this.STUDENTS_DB[studentId] || this.STUDENTS_DB["1akit_bilan"];

    // Sort subjects by score ascending (lowest score first!)
    const sortedDisciplines = [...this.DISCIPLINES_DB].sort((a, b) => a.score - b.score);

    // Ensure the lowest 2 subjects are flagged as weak
    sortedDisciplines.forEach((d, idx) => {
      d.isWeak = idx < 2;
    });

    return {
      ...rawStudent,
      disciplines: sortedDisciplines,
    };
  }

  /**
   * Updates student score for a discipline after a quiz attempt
   */
  public static updateDisciplineScore(disciplineId: string, newQuizScorePercent: number): void {
    const disc = this.DISCIPLINES_DB.find((d) => d.id === disciplineId);
    if (disc) {
      // Dynamic average
      disc.score = Math.round((disc.score + newQuizScorePercent) / 2);
      disc.progressPercent = disc.score;
      disc.scoreSource = "quiz_avg";
    }
  }

  /**
   * Returns a single discipline by ID
   */
  public static getDisciplineById(disciplineId: string): StudentDisciplineInfo | undefined {
    return this.DISCIPLINES_DB.find((d) => d.id === disciplineId);
  }
}
