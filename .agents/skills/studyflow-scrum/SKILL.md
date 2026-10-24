---
name: studyflow-scrum
description: >-
  Guide for Antigravity agents to inspect, branch, implement, test, and submit
  Scrum tasks from docs/SPRINT_S1_TASKS.md for the StudyFlow project.
---

# StudyFlow Scrum Execution Workflow for Antigravity

When a user asks you to implement or assist with a Scrum task in the **StudyFlow** project, follow this exact workflow:

## Step 1: Identify Task & Requirements
1. Open and read `docs/SPRINT_S1_TASKS.md`.
2. Locate the specific task identifier (e.g., `TASK-S1-01`).
3. Note all Acceptance Criteria and related dependencies.
4. Verify that the task is within the **two core priorities**:
   - Lab Reports (DOCX generation).
   - Exam/Test Preparation (Flashcards & Quizzes).

## Step 2: Git Branching Protocol
1. Ensure the working tree is clean.
2. Checkout the latest `dev` branch:
   ```bash
   git checkout dev
   git pull origin dev
   ```
3. Create an isolated feature branch named after the task:
   ```bash
   git checkout -b feature/<task-id>-<short-description>
   ```

## Step 3: Implementation Rules
- **Backend (TypeScript):**
  - Use strict types. Avoid `any`.
  - Handle errors gracefully using `try/catch` and standard HTTP status codes.
  - MariaDB queries **MUST be parameterized** (`pool.query("SELECT ... WHERE id = ?", [id])`).
  - Read configuration exclusively from `process.env` (never commit keys/passwords).
  - Use the `docx` library for Word document creation.
- **Frontend (HTML/CSS):**
  - Use clean, accessible HTML5 elements.
  - Use CSS Variables defined in `frontend/css/styles.css`.
  - Use native `fetch` for API communication.
  - Keep the interface completely in the Ukrainian language.

## Step 4: Verification & Build
Before committing, always test the build:
```bash
cmd /c "cd backend && npm run build"
```
Ensure there are no TypeScript compiler errors or missing types.

## Step 5: Commit & Pull Request Preparation
1. Commit changes using Conventional Commits:
   ```bash
   git add <modified-files>
   git commit -m "feat(<scope>): <short description of changes>"
   ```
2. Push branch to remote:
   ```bash
   git push -u origin feature/<task-id>-<short-description>
   ```
3. Format the PR description using `.github/pull_request_template.md` and link the corresponding Task ID.
