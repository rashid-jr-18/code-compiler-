# EduTech Cloud Compiler & Assessment Platform — Client Demo Guide

A simple, step-by-step guide to presenting the **EduTech Compiler & Assessment Platform** to clients in clear business English.

---

## 1. Quick Demo Flow Chart (Start to Finish)

Follow this order during a 10–15 minute live client presentation:

```mermaid
flowchart TD
    A["1. Start Inside Brightspace LMS\nOpen Course -> Click Tool Link"] --> B["2. Workspace Tab\nCourse Overview, Roster Sync & Published Assessments"]
    B --> C["3. Free Code Tab\nShow 20 Languages, Live Web/SQL Preview & Debug"]
    C --> D["4. Data Science Tab\nShow Python ML Notebook & Live Charts"]
    D --> E["5. Library Tab\nBrowse Problems, Create Coding/DS Question or Import"]
    E --> F["6. Set Assessment Tab\nPick Problems, Language Rules, Timer & AI Proctoring"]
    F --> G["7. Student Exam Experience\nCamera + Screen Consent, Kiosk Lock & Auto-Grading"]
    G --> H["8. Results & Proctoring Portal\nReview Scores, Export to Brightspace & Watch Video Evidence"]
```

---

## 2. How to Start Your Demo (Opening Pitch — 30 Seconds)

**What to open:** Log into Brightspace as an Instructor, open your course, and click your LTI tool link (e.g., **Edutech Compiler**).

**What to say to the client:**
> *"This platform plugs directly inside Brightspace using LTI 1.3 — there are no separate logins for teachers or students. Every course automatically gets its own isolated workspace where instructors can teach coding, run Data Science notebooks, create proctored coding exams, auto-grade student code, and push grades straight back to the Brightspace Gradebook."*

Point to the **Top Navigation Bar** briefly:
- **Course Name Badge:** Dynamically detects and locks to the exact Brightspace course you opened.
- **Role Badge (`FACULTY` / `LEARNER`):** Automatically adapts the interface depending on who logs in.
- **Streak Widget:** Tracks daily coding consistency and opens the learner analytics drawer.
- **Top-Right Icons:** **Editor Settings** (theme, font size, word wrap, autocomplete) and **Dark / Light Mode** toggle.

---

## 3. Tab-by-Tab Explanation (Simple Business English)

### A. Workspace Tab (Course Control Center)

**Business Purpose:** The home base for a specific Brightspace course. Instructors manage assessments and review grades here; students see and launch their assigned exams here.

**Key Features to Show:**
- **Course-Isolated Workspace:** Each Brightspace course only sees its own assessments and learners — zero cross-course mixing.
- **Sync Roster:** Pulls the latest enrolled students directly from Brightspace into the assessment dashboard.
- **Existing Assessments List:** Displays every assessment in this course with due dates, total points, and completion status.
- **Quick Actions:** Click **Set Assignment** to create a new assessment, or click **View Results** on any assessment to inspect student code, scores, proctoring snapshots, and **Export Grades to Brightspace**.
- **Community Tab (Quick mention):** Built-in course Q&A forum where students can post coding doubts, share solutions, upvote answers, and instructors can mark accepted solutions.

**Simple Pitch Line:**
> *"Workspace gives instructors a single dashboard per course to sync their Brightspace classlist, publish coding exams directly into the course modules, and export final grades back to Brightspace."*

---

### B. Free Code Tab (Interactive Multi-Language Playground)

**Business Purpose:** Lets students and instructors write, test, and debug code instantly in the browser without installing anything on their laptops.

**Key Features to Show:**
- **20 Live-Synced Languages:** Python3, C++, C, Java, JavaScript, TypeScript, C#, Go, Rust, Kotlin, Swift, Ruby, PHP, Dart, Scala, Elixir, Erlang, SQL, Bash, and HTML/CSS/JS.
- **Sandboxed Execution + Smart Queue:** Code runs safely inside isolated server containers with a built-in priority queue so multiple students running code simultaneously won't slow down the system.
- **Live Web Preview (HTML/CSS/JS):** Switch to HTML to show instant live page rendering and console output directly in the browser.
- **Interactive SQL Viewer:** Switch to SQL to show clean tabular query results.
- **Interactive Input (`stdin`) Prompt:** Programs using `Scanner`, `input()`, or `cin` automatically prompt the user to enter custom test inputs before running, with quick Edit/Clear controls.
- **Debug Mode:** Side-by-side diagnostic runner with custom `stdin` testing and execution timing.
- **Professional Editor:** Monaco editor (VS Code engine) with resizable split screen and customizable font/theme via top-bar **Settings**.

**Simple Pitch Line:**
> *"Students don't waste hours setting up compilers on Windows or Mac. They get a VS Code-style playground supporting 20 languages, live web previews, and interactive SQL right inside Brightspace."*

---

### C. Data Science Tab (Interactive Python & ML Notebook)

**Business Purpose:** A zero-setup, Jupyter-style coding environment built specifically for Data Science, Analytics, and Machine Learning courses.

**Key Features to Show:**
- **Pre-Loaded ML Libraries:** Ready out of the box with `numpy`, `pandas`, `matplotlib`, `seaborn`, and `scikit-learn`.
- **Multi-Cell Notebook Workflow:** Instructors and students can add multiple code cells (**Add Cell**), run individual cells, run the entire notebook (**Run All**), or **Clear** outputs.
- **Inline Chart Rendering (`plt.show()`):** Run a quick `matplotlib` bar/line chart to show crisp high-resolution graphs rendered directly under the cell alongside text output.
- **Seamless Assessment Support:** When a Data Science problem is assigned in an exam, the student automatically gets this interactive Notebook interface instead of a plain compiler.

**Simple Pitch Line:**
> *"For Data Science and AI courses, students get an instant Jupyter-style notebook with pandas, matplotlib, and scikit-learn pre-installed—charts render right inline with zero local setup."*

---

### D. Library Tab (Problem Bank, Problem Creator & Importer)

**Business Purpose:** A central reusable bank of coding and Data Science challenges that instructors can browse, create, customize, or import in seconds.

**Key Features to Show:**
1. **Browse & Filter:** Search problems by keyword, **Category** (Algorithms, SQL, Data Science, etc.), and **Difficulty** (`Easy`, `Medium`, `Hard`), with solved status indicators.
2. **Create Problem (Click `+ Create Problem`):**
   - **Two Tracks:** Choose **Programming (Code Compiler)** or **Data Science / ML (Notebook)**.
   - **Language Control:** Pick any combination of the 20 languages (or lock Data Science problems to Python3).
   - **Public vs. Hidden Test Cases:** Add visible sample cases (so students can test their logic) and hidden grading test cases (to prevent hardcoding answers), each with custom point weights and quick point buttons (`10pt`, `20pt`, `25pt`, `30pt`).
   - **Chart & Output Evaluation:** For Data Science problems, add a 1-click chart/output evaluation rubric.
3. **Import Problems (Problem Explorer & Smart Paste):**
   - Browse and import structured problems from popular platforms (**CodeChef, LeetCode, HackerRank, GeeksforGeeks**) or paste raw problem text via **Smart Paste** to auto-extract description and test cases.

**Simple Pitch Line:**
> *"Instructors can build their own coding or Data Science problems with hidden anti-cheating test cases, or import ready-made problems in one click and reuse them across courses."*

---

### E. Set Assessment Tab (Assessment & Exam Builder)

**Business Purpose:** Turns problems from the Library into timed, secure, auto-graded Brightspace assessments with strict language rules and AI proctoring.

**Key Features to Show:**
1. **Assessment Details:** Set title, student instructions, due date, and optional **Timed Exam** countdown (e.g., 60 minutes).
2. **Exam Security & Proctoring Controls:**
   - **Webcam Proctoring:** Periodic verification frames + continuous webcam recording.
   - **Browser Kiosk Mode:** Forces fullscreen, captures full-screen recording, detects tab switches / window exits, and blocks external copy-paste.
   - **Violation Limit & Policy:** Configure warning limits (e.g., 3 warnings) and choose the action (`Flag for Review`, `Auto-Submit`, or `Warn Only`).
   - **AI Attention & Gaze Monitoring (Soft Flags):** Optional smart face/gaze check that logs soft review notes (`LOOKING_AWAY`, `NO_FACE_DETECTED`, `MULTIPLE_FACES`) without unfairly auto-submitting a student for minor movements.
3. **Selected Problems & Per-Problem Rules:**
   - Switch between **Programming** and **Data Science & ML** problems easily.
   - Customize points per question.
   - **Multi-Select Language Restriction:** Allow **All Languages (20)**, click **Top 5** (Python3, Java, C++, C, JS), pick **any custom subset (e.g., 5 specific languages)**, or lock to **1 specific language**.
4. **One-Click Publish to Brightspace:** Click **Create & Publish** to create the assessment and automatically link it into Brightspace course content & Gradebook.

**Simple Pitch Line:**
> *"In under two minutes, a professor can assemble a multi-question coding test, restrict which 5 languages students may use, turn on webcam and kiosk proctoring, and publish it directly into Brightspace."*

---

## 4. Closing the Demo: Student Exam + Proctoring Review

After publishing an assessment, show the end-to-end payoff in 2 quick steps:

1. **Student View (Exam Mode):**
   - Student opens the assessment -> sees **Pre-Exam Check** (grants Camera + Full Screen Share permission before starting).
   - Exam launches locked in **Fullscreen Kiosk Mode** with countdown timer, restricted language dropdown, public test-case runner, and **Submit Assessment**.
   - On submit, the server runs all public + hidden test cases through a **queued sandbox**, calculates the authoritative score, and saves the submission.

2. **Instructor Proctoring & Grading Review:**
   - **In Workspace -> View Results:** Inspect submitted code, test-case pass/fail breakdown, and click **Export Grade to Brightspace** (pushes score via LTI AGS).
   - **Proctoring Recordings Portal (`/compiler/proctoring/recordings`):**
     - Protected by university instructor login.
     - Plays **Exam Screen Recording + Webcam Recording side-by-side** (with `1x` to `4x` speed controls).
     - Displays **Cheating & Violation Timeline** with clickable timestamps (`Click to jump` directly to the exact second a student exited fullscreen or switched tabs).
     - Separately lists **AI Attention & Gaze Flags** so instructors can review focus without mixing them with hard violations.

---

## 5. Common Client Questions & Simple Answers

| Client Question | Simple Answer |
| :--- | :--- |
| **Do students need another username/password?** | No. They click inside Brightspace and LTI 1.3 signs them in automatically with their exact Brightspace role and course. |
| **What happens if 100 students click Run/Submit at once?** | Our backend uses a **bounded priority execution queue**. Interactive runs get priority, grading jobs process smoothly in parallel batches, and the server never crashes or slows down. |
| **Can students cheat by pasting code or switching tabs?** | When Kiosk & Camera Proctoring are enabled, tab switches, fullscreen exits, and external copy-paste attempts are blocked/logged with violation alerts, webcam snapshots, and full video evidence. |
| **Will minor movements (like sipping water) fail a student?** | No. **AI Attention Monitoring** records minor distractions (`LOOKING_AWAY`, `NO_FACE_DETECTED`) as soft review notes for the instructor — they do **not** increment the violation limit or auto-submit the exam. |
| **How do grades reach Brightspace?** | Instructors review results in the dashboard and export official scores directly to Brightspace Gradebook via LTI Advantage (AGS). |
