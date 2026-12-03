# 📊 SDLC & DORA Metrics Web Tracker

> **Turning raw engineering data into actionable delivery insights through SQL analytics and AI-assisted workflows.**

![Next.js](https://img.shields.io/badge/Next.js-14+-black?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue?style=flat-square&logo=typescript)
![SQLite](https://img.shields.io/badge/SQL-Analytics-003B57?style=flat-square&logo=sqlite)
![AI-Assisted](https://img.shields.io/badge/Workflow-Cursor_Rules_%26_AI-purple?style=flat-square)

## 🎯 Problem Statement

Traditional BI dashboards often become static reports that engineering leaders check once a month without driving real process changes. To improve software delivery predictability and developer productivity, teams need **actionable, transparent analytics** that pinpoint exact bottlenecks across the Software Development Lifecycle (SDLC)—from Pull Request creation to production deployment.

This project is a lightweight web-based analytics tool built to track **DORA Metrics** and **Flow Metrics**, detect squad-level bottlenecks via raw SQL queries, and simulate process improvements in real time.

---

## 🚀 Key Features

* **End-to-End DORA Metrics:** Tracks *Deployment Frequency*, *Lead Time for Changes*, *Change Failure Rate (CFR)*, and *Mean Time to Recovery (MTTR)* against industry benchmarks (Elite, High, Medium, Low).
* **Squad-Level Bottleneck Detection:** Segments cycle time across SDLC stages (*Coding*, *Code Review*, and *Deployment*) to expose hidden friction points.
* **"What-If" Process Simulator:** Interactive slider allowing engineering managers to model how reducing Code Review wait times impacts overall Lead Time and squad throughput.
* **SQL Transparency Drawer:** Built-in query inspector displaying the exact SQL aggregations behind every KPI—bridging the gap between visual metrics and raw data trust.

---

## 🖼️ Dashboard Preview

![Dashboard Preview](docs/dashboard-preview.png)

---

## 🔍 Sample Analytical Insight (Storytelling)

Using a seeded dataset of **60 deployments and Pull Requests across 3 squads** (*Checkout*, *Catalog*, and *Payments*) over a 30-day window, the SQL engine automatically surfaces an actionable bottleneck:

* **Finding:** While the *Payments* squad maintains a healthy *Deployment Frequency*, its overall **Lead Time is 2.4x higher** than *Checkout*.
* **Root Cause:** Stage segmentation reveals that **68% of the Payments squad's Cycle Time is spent waiting for the first Code Review** (especially on PRs exceeding 400 lines of code).
* **Actionable Recommendation:** Implement automated PR size alerts and establish a team SLA of `< 4 hours` for first review. According to the **What-If Simulator**, reducing review wait time by 40% lowers total Lead Time by **27%**.

---

## 🤖 AI-Assisted Engineering Workflow (Cursor Rules)

This repository demonstrates how structured AI context improves development speed and analytical accuracy:

* **Grounded Context (`.cursor/rules/engineering-metrics.mdc`):** Defined domain-specific rules governing exact mathematical formulas for DORA and Flow metrics so AI-generated SQL queries remain consistent and hallucination-free.
* **Explicit SQL over Heavy ORMs:** Instructed the AI workflow to generate clean, auditable SQL (`CASE WHEN`, epoch time diffs, and aggregations) rather than abstracted ORM calls.
* **Git Best Practices:** Developed using feature branching (`feat/dora-dashboard`), structured commits, and documented Pull Requests.

---

## 🛠️ Tech Stack

* **Frontend & Full-Stack Framework:** Next.js (App Router), React, TypeScript, Tailwind CSS
* **Data & Analytics Engine:** SQLite (`better-sqlite3`), Raw Analytical SQL
* **AI & Tooling:** Cursor IDE (Custom `.mdc` Rules), Git & GitHub

---

## ⚙️ Getting Started

### Prerequisites
* Node.js 18+ installed
* npm or yarn

### Installation & Local Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com
   cd sdlc-dora-metrics-tracker
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Run the development server:**
   ```bash
   npm run dev
   ```
   *(The SQLite database and realistic 30-day seed data will initialize automatically on the first API request).*

4. **Open in your browser:**
   Navigate to `http://localhost:3000` to explore the dashboard, test the What-If simulator, and inspect the underlying SQL queries.

---

## 👤 Author

**Matheus Moura Marrara**  
**LinkedIn:** [Matheus Moura Marrara](https://br.linkedin.com/in/matheus-moura-marrara-0922a0140)
