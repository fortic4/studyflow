const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', '..', 'docs', 'SPRINT_S2_TASKS.md');
let content = fs.readFileSync(filePath, 'utf8');

// Update board statuses
const replacements = [
  // S2-04
  ['| AI / Backend | ⚪ To Do | `feature/TASK-S2-04-ai-lab-report` |',
   '| AI / Backend | 🟢 **Done** | `feature/TASK-S2-04-ai-lab-report` |'],
  // S2-05
  ['| Backend | ⚪ To Do | `feature/TASK-S2-05-pdf-export` |',
   '| Backend | 🟢 **Done** | `feature/TASK-S2-05-pdf-export` |'],
  // S2-02
  ['| Bot Dev / `@fortic4` | ⚪ To Do | `feature/TASK-S2-02-bot-inline-quiz` |',
   '| Bot Dev / `@fortic4` | 🟢 **Done** | `feature/TASK-S2-02-bot-inline-quiz` |'],
  // S2-03
  ['| Bot Dev | ⚪ To Do | `feature/TASK-S2-03-bot-commands` |',
   '| Bot Dev | 🟢 **Done** | `feature/TASK-S2-03-bot-commands` |'],
  // S2-07
  ['| Bot / DB | ⚪ To Do | `feature/TASK-S2-07-question-feedback` |',
   '| Bot / DB | 🟢 **Done** | `feature/TASK-S2-07-question-feedback` |'],
];

for (const [old, nw] of replacements) {
  if (content.includes(old)) {
    content = content.replace(old, nw);
    console.log('✅ Updated:', old.substring(0, 40));
  } else {
    console.log('⚠️ Not found:', old.substring(0, 40));
  }
}

// Update acceptance criteria checkboxes
// S2-04
content = content.replace(
  /### \[TASK-S2-04\][\s\S]*?(?=---)/,
  (match) => match.replace(/- \[ \]/g, '- [x]')
);
// S2-05
content = content.replace(
  /### \[TASK-S2-05\][\s\S]*?(?=---)/,
  (match) => match.replace(/- \[ \]/g, '- [x]')
);
// S2-02
content = content.replace(
  /### \[TASK-S2-02\][\s\S]*?(?=---)/,
  (match) => match.replace(/- \[ \]/g, '- [x]')
);
// S2-03
content = content.replace(
  /### \[TASK-S2-03\][\s\S]*?(?=---)/,
  (match) => match.replace(/- \[ \]/g, '- [x]')
);
// S2-07
content = content.replace(
  /### \[TASK-S2-07\][\s\S]*?(?=---)/,
  (match) => match.replace(/- \[ \]/g, '- [x]')
);

fs.writeFileSync(filePath, content);
console.log('\n🎉 Sprint board updated successfully!');
