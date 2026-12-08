# ВИСНОВКИ

У межах виконання курсової роботи спроєктовано, програмно реалізовано, перевірено та розгорнуто у хмарному середовищі веб-систему інтелектуального тестування студентів **StudyFlow** для Вінницького національного технічного університету (ВНТУ).

Роботу виконано студентською інженерною командою групи 1АКІТР-26б кафедри автоматизації та інтелектуальних інформаційних технологій (АІІТ) у складі Білана А. Д., Івашина К. та Гулішевського О. Р. під керівництвом к.т.н., доц. Паламарчука Є. А.

За результатами дослідження та розробки досягнуто таких основних результатів:
1. **Проведено аналітичний огляд предметної області та освітніх аналогів** (JetIQ ВНТУ, Anki, Quizlet, Kahoot, ChatGPT), обґрунтовано застосування математичної моделі кривої забування Еббінгауза та алгоритму інтервального повторення **SuperMemo-2 (SM-2)**, а також документально проведено продуктовий розворот (*Product Pivot*) із вилученням застарілої генерації звітів та фокусуванням системи на контролі знань.
2. **Організовано командну розробку за методологією Agile Scrum** протягом чотирьох ітерацій (Спринти 1–4, сумарно 160 Story Points) із використанням моделі розгалуження GitFlow, матриці відповідальності RACI та календарного планування за діаграмою Ганта.
3. **Реалізовано серверну архітектуру на базі Node.js та TypeScript 5.6 (`strict: true`)** з прямою інтеграцією до університетського API **JetIQ** (`login`, `journ_list`, `journ_view`, `view=g`, каталог матеріалів `subj3.php`/`by2.php`), ізоляцією сесій користувачів через `HttpOnly` cookie, роздільним контролем доступу RBAC (`403 Forbidden`), маскуванням чутливих параметрів та захищеним адміністративним центром `#/admin`.
4. **Побудовано конвеєр інтелектуальної обробки навчальних матеріалів і тестування:** розроблено компілятор конспектів у канонічний формат **JSON v2.0**, спільний банк квізів (10 / 15 / 25 питань і тематичні тести), валідацію відповідей ШІ бібліотекою Zod, двошарове кешування на базі `SHA-256` з квотуванням (20 запитів/добу), рушій SM-2 із режимом Cram, експорт колод в **Anki (CSV/TSV з UTF-8 BOM)**, систему гейміфікації XP/ECTS та мобільний Telegram-бот на базі фреймворку `grammY`.
5. **Створено легковажний адаптивний клієнтський PWA-інтерфейс** із 4 вкладками («Предмети», «Матеріали», «Квізи», «Журнал»), підтримкою світлої та темної тем, офлайн-кешем Service Worker і міжвкладковою синхронізацією через `BroadcastChannel`.
6. **Здійснено хмарне розгортання та комплексну верифікацію системи:** інтерфейс розміщено на **GitHub Pages** (`https://fortic4.github.io/studyflow/`), серверний API — на **Render** (`https://studyflow-api-linw.onrender.com`), налаштовано конвеєри CI/CD та Keep-Alive у GitHub Actions, а також контейнерну інфраструктуру Docker Compose + Nginx для автономного хостингу. Автоматизовані набори тестів (`test:session` — 17/17, `test:anki` — 20/20, `testQuizPivotEndpoints` — 19/19, `test:features` — успішно) та перевірка в браузері на роздільних здатностях `1280×800` і `390×844` підтвердили надійність і готовність системи до практичного використання студентами ВНТУ.

---

## СПИСОК ВИКОРИСТАНИХ ДЖЕРЕЛ

1. Методичні вказівки до виконання курсової роботи з дисципліни «Веб-технології та веб-дизайн» для студентів спеціальності 126 «Інформаційні системи та технології» / уклад. Є. А. Паламарчук. — Вінниця : ВНТУ, 2024. — 38 с.
2. ДСТУ 3008:2015. Інформація та документація. Звіти у сфері науки і техніки. Структура та правила оформлювання. — Чинний від 2016-07-01. — Київ : ДП «УкрНДНЦ», 2016. — 26 с.
3. ДСТУ 8302:2015. Інформація та документація. Бібліографічне посилання. Загальні положення та правила складання. — Київ : ДП «УкрНДНЦ», 2016. — 17 с.
4. Сазерленд Дж. Scrum. Навчитись робити вдвічі більше за менший час / Д. Сазерленд ; пер. з англ. — Київ : Наш Формат, 2019. — 280 с.
5. Фаулер М. Рефакторинг. Вдосконалення коду існуючих програм / М. Фаулер. — 2-ге вид. — Бостон : Addison-Wesley, 2018. — 448 с.
6. Freeman A. Pro TypeScript: Application-Scale JavaScript Development / A. Freeman. — 2nd ed. — New York : Apress, 2020. — 487 p.
7. Cantelon M., Harter M., Holowaychuk T., Rajlich N. Node.js in Action / M. Cantelon et al. — 2nd ed. — Shelter Island : Manning Publications, 2017. — 432 p.
8. Bartholomew D. Getting Started with MariaDB / D. Bartholomew. — 2nd ed. — Birmingham : Packt Publishing, 2015. — 182 p.
9. Ebbinghaus H. Memory: A Contribution to Experimental Psychology / H. Ebbinghaus. — New York : Teachers College, Columbia University, 1913. — 123 p.
10. Roediger H. L., Karpicke J. D. The Power of Testing Memory: Basic Research and Implications for Educational Practice // Perspectives on Psychological Science. — 2006. — Vol. 1, No. 3. — P. 181–210.
11. Wozniak P. Optimization of repetition spacing in computer-assisted learning : Master's thesis / Piotr Wozniak. — University of Technology in Poznan, 1990. — 78 p.
12. Brown S. The C4 Model for Visualising Software Architecture / S. Brown. — Leanpub, 2019. — 180 p.
13. JetIQ ВНТУ — Електронний освітній простір Вінницького національного технічного університету. — Режим доступу: https://iq.vntu.edu.ua (дата звернення: 08.12.2026).
14. Zod Documentation: TypeScript-first schema validation with static type inference. — Режим доступу: https://zod.dev (дата звернення: 08.12.2026).
15. grammY: The Telegram Bot Framework for TypeScript & JavaScript. — Режим доступу: https://grammy.dev (дата звернення: 08.12.2026).
16. OWASP Foundation. OWASP Top Ten Web Application Security Risks & Session Management Cheat Sheet. — Режим доступу: https://owasp.org (дата звернення: 08.12.2026).
17. Render & GitHub Actions Documentation: Web Services, Blueprints and CI/CD Workflows. — Режим доступу: https://docs.github.com/actions (дата звернення: 08.12.2026).
18. Docker & Nginx Documentation: Multi-stage builds, Reverse Proxy and TLS. — Режим доступу: https://docs.docker.com (дата звернення: 08.12.2026).
