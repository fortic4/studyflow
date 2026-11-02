# Agent Directives & Repository Standards

All agents working within this repository must adhere to the rules established in `GEMINI.md`.

## Core Directives:
- **Scope Restriction:** Only 2 priorities:
  1. Lab Reports (.docx generation).
  2. Exam & Test Preparation (Flashcards & Quizzes).
- **TypeScript:** Strict type checking without unhandled exceptions.
- **MariaDB:** Parameterized SQL queries only.
- **Security:** Zero credentials committed. Environment variables via `.env`.
- **Incremental Code Modification Only:** NEVER rewrite code from scratch. Only edit, extend, and append to existing implementations while preserving functionality.
- **Git:** Work from `dev`, branch `feature/*`, PR into `dev`. Never commit directly to `main`.

For complete guidelines and sprint tasks, refer to [GEMINI.md](file:///GEMINI.md), [docs/SPRINT_S2_TASKS.md](file:///docs/SPRINT_S2_TASKS.md) and [docs/SPRINT_S1_TASKS.md](file:///docs/SPRINT_S1_TASKS.md).
