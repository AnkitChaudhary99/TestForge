import path from "node:path";

import type {
  TestReport,
} from "../../schemas/report.schema.js";


function escapeHtml(value: unknown): string {

  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

}


function statusClass(status: string): string {

  return status.toLowerCase();

}


function generateAttemptHtml(
  attempt: TestReport["testCases"][number]["attempts"][number]
): string {

  const stepsHtml = attempt.steps.map((step) => `

    <div class="step">

      <span class="step-status ${step.passed ? "passed" : "failed"}">
        ${step.passed ? "PASS" : "FAIL"}
      </span>

      <div>

        <div class="step-description">
          ${escapeHtml(step.description)}
        </div>

        <div class="step-message">
          ${escapeHtml(step.message)}
        </div>

      </div>

    </div>

  `).join("");


  const screenshotHtml = attempt.screenshot
    ? (() => {

        const filename = path.basename(
          attempt.screenshot
        );

        const relativePath =
          `../screenshots/${encodeURIComponent(filename)}`;

        return `

          <div class="screenshot-box">

            <strong>Failure Screenshot</strong>

            <p>
              <a href="${escapeHtml(relativePath)}" target="_blank">
                Open full screenshot
              </a>
            </p>

            <a href="${escapeHtml(relativePath)}" target="_blank">

              <img
                src="${escapeHtml(relativePath)}"
                alt="Test failure screenshot"
                class="screenshot"
              >

            </a>

          </div>

        `;

      })()
    : "";


  return `

    <div class="attempt-card">

      <div class="attempt-header">

        <h4>Attempt ${attempt.attemptNumber}</h4>

        <span class="badge ${statusClass(attempt.status)}">
          ${escapeHtml(attempt.status)}
        </span>

      </div>

      <div class="steps">

        ${stepsHtml || "<p>No execution steps recorded.</p>"}

      </div>

      ${attempt.error ? `

        <div class="failure-box">

          <strong>Execution Error</strong>

          <p>${escapeHtml(attempt.error)}</p>

        </div>

      ` : ""}

      ${screenshotHtml}

    </div>

  `;

}


export function generateHtmlReport(
  report: TestReport
): string {

  const testCasesHtml = report.testCases.map((test) => {

    const attemptsHtml = test.attempts.map(
      generateAttemptHtml
    ).join("");


    return `

      <article class="test-card">

        <div class="test-header">

          <div>

            <span class="test-id">
              ${escapeHtml(test.testCaseId)}
            </span>

            <h3>${escapeHtml(test.testCaseName)}</h3>

            <p>${escapeHtml(test.description)}</p>

          </div>

          <span class="badge ${statusClass(test.status)}">
            ${escapeHtml(test.status)}
          </span>

        </div>


        <div class="test-meta">

          <span>Priority: ${escapeHtml(test.priority)}</span>

          <span>Attempts: ${test.attempts.length}</span>

        </div>


        <div class="attempts-section">

          <h4>Execution History</h4>

          ${attemptsHtml}

        </div>


        ${test.failureMessage ? `

          <div class="failure-box">

            <strong>Final Failure</strong>

            <p>${escapeHtml(test.failureMessage)}</p>

          </div>

        ` : ""}


        ${test.recoveryReason ? `

          <div class="recovery-box">

            <strong>Recovery Information</strong>

            <p>${escapeHtml(test.recoveryReason)}</p>

          </div>

        ` : ""}

      </article>

    `;

  }).join("");


  const diagnosesHtml =
    report.failureAnalysis?.diagnoses.map((diagnosis) => `

      <article class="analysis-card">

        <h3>${escapeHtml(diagnosis.testCaseId)}</h3>

        <p>
          <strong>Failure type:</strong>
          ${escapeHtml(diagnosis.failureType)}
        </p>

        <p>
          <strong>Severity:</strong>
          ${escapeHtml(diagnosis.severity)}
        </p>

        <p>
          <strong>Likely cause:</strong>
          ${escapeHtml(diagnosis.likelyCause)}
        </p>

        <p>
          <strong>Evidence:</strong>
          ${escapeHtml(diagnosis.evidence)}
        </p>

        <p>
          <strong>Suggested action:</strong>
          ${escapeHtml(diagnosis.suggestedAction)}
        </p>

      </article>

    `).join("") ?? "";


  const recoveryHtml =
    report.recovery?.decisions.map((decision) => `

      <tr>

        <td>${escapeHtml(decision.testCaseId)}</td>

        <td>${decision.shouldRetry ? "Yes" : "No"}</td>

        <td>${escapeHtml(decision.reason)}</td>

        <td>${decision.maxAttempts}</td>

      </tr>

    `).join("") ?? "";


  return `

<!DOCTYPE html>

<html lang="en">

<head>

  <meta charset="UTF-8">

  <meta name="viewport" content="width=device-width, initial-scale=1.0">

  <title>
    TestForge Report - ${escapeHtml(report.website.title)}
  </title>


  <style>

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 32px;
      background: #f4f6fa;
      color: #202938;
      font-family: Arial, sans-serif;
    }

    .container {
      max-width: 1100px;
      margin: auto;
    }

    .header {
      background: #172554;
      color: white;
      padding: 30px;
      border-radius: 12px;
      margin-bottom: 25px;
    }

    .header h1 {
      margin: 0 0 10px;
      font-size: 30px;
    }

    .header p {
      margin: 6px 0;
      color: #dbeafe;
      overflow-wrap: anywhere;
    }

    .section {
      margin-top: 30px;
    }

    .section h2 {
      margin-bottom: 16px;
    }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 14px;
    }

    .summary-card {
      background: white;
      padding: 20px;
      border-radius: 10px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }

    .summary-card h3 {
      margin: 0;
      font-size: 28px;
    }

    .summary-card p {
      margin: 8px 0 0;
      color: #64748b;
    }

    .passed {
      color: #15803d;
    }

    .failed {
      color: #dc2626;
    }

    .flaky {
      color: #d97706;
    }

    .test-card,
    .analysis-card {
      background: white;
      border-radius: 10px;
      padding: 22px;
      margin-bottom: 16px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }

    .test-header {
      display: flex;
      justify-content: space-between;
      gap: 15px;
    }

    .test-header h3 {
      margin: 8px 0;
    }

    .test-header p {
      color: #64748b;
    }

    .test-id {
      color: #64748b;
      font-size: 13px;
    }

    .badge {
      height: fit-content;
      padding: 7px 12px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: bold;
      text-transform: uppercase;
      background: #f1f5f9;
    }

    .badge.passed {
      background: #dcfce7;
    }

    .badge.failed {
      background: #fee2e2;
    }

    .badge.flaky {
      background: #fef3c7;
    }

    .test-meta {
      display: flex;
      gap: 20px;
      margin: 15px 0;
      color: #64748b;
      font-size: 13px;
    }

    .attempts-section {
      border-top: 1px solid #e2e8f0;
      padding-top: 15px;
    }

    .attempt-card {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 16px;
      margin: 14px 0;
      background: #fafcff;
    }

    .attempt-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .attempt-header h4 {
      margin: 0;
    }

    .step {
      display: flex;
      gap: 12px;
      padding: 12px 0;
      border-bottom: 1px solid #f1f5f9;
    }

    .step-status {
      font-size: 11px;
      font-weight: bold;
    }

    .step-description {
      font-size: 13px;
      font-weight: bold;
      overflow-wrap: anywhere;
    }

    .step-message {
      color: #64748b;
      margin-top: 5px;
      font-size: 13px;
    }

    .failure-box,
    .recovery-box,
    .screenshot-box {
      padding: 14px;
      margin-top: 15px;
      border-radius: 8px;
      overflow-wrap: anywhere;
    }

    .failure-box {
      background: #fef2f2;
      color: #991b1b;
    }

    .recovery-box {
      background: #eff6ff;
      color: #1e40af;
    }

    .screenshot-box {
      background: #f1f5f9;
    }

    .screenshot {
      display: block;
      max-width: 100%;
      max-height: 450px;
      margin-top: 12px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
    }

    .failure-box p,
    .recovery-box p {
      margin-bottom: 0;
    }

    .analysis-card p {
      line-height: 1.5;
    }

    .assessment {
      padding: 15px;
      background: #eff6ff;
      border-radius: 8px;
      overflow-wrap: anywhere;
    }

    .metrics {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
      margin-top: 18px;
    }

    .metric {
      padding: 18px;
      background: #eaf0ff;
      border-radius: 10px;
    }

    .metric h3 {
      margin: 0;
      font-size: 26px;
    }

    .metric p {
      margin-bottom: 0;
      color: #475569;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      background: white;
      border-radius: 8px;
      overflow: hidden;
    }

    th, td {
      padding: 14px;
      text-align: left;
      border-bottom: 1px solid #e2e8f0;
      overflow-wrap: anywhere;
    }

    th {
      background: #e2e8f0;
    }

    .footer {
      margin-top: 35px;
      padding: 20px;
      text-align: center;
      color: #64748b;
      font-size: 13px;
    }

    @media (max-width: 800px) {

      body {
        padding: 15px;
      }

      .summary-grid {
        grid-template-columns: repeat(2, 1fr);
      }

      .test-header {
        flex-direction: column;
      }

    }

    @media print {

      body {
        background: white;
        padding: 0;
      }

      .summary-card,
      .test-card,
      .analysis-card {
        box-shadow: none;
        border: 1px solid #e2e8f0;
        break-inside: avoid;
      }

    }

  </style>

</head>


<body>

<div class="container">


  <header class="header">

    <h1>TestForge</h1>

    <p>Autonomous AI Software Testing Report</p>

    <p>
      Website:
      ${escapeHtml(report.website.title)}
    </p>

    <p>
      URL:
      ${escapeHtml(report.website.url)}
    </p>

    <p>
      Report ID:
      ${escapeHtml(report.reportId)}
    </p>

    <p>
      Generated:
      ${escapeHtml(report.generatedAt)}
    </p>

  </header>



  <section class="section">

    <h2>Execution Summary</h2>

    <div class="summary-grid">

      <div class="summary-card">
        <h3>${report.summary.totalTests}</h3>
        <p>Total Tests</p>
      </div>

      <div class="summary-card">
        <h3 class="passed">${report.summary.passed}</h3>
        <p>Passed</p>
      </div>

      <div class="summary-card">
        <h3 class="failed">${report.summary.failed}</h3>
        <p>Failed</p>
      </div>

      <div class="summary-card">
        <h3 class="flaky">${report.summary.flaky}</h3>
        <p>Flaky</p>
      </div>

    </div>


    <div class="metrics">

      <div class="metric">

        <h3>${report.summary.firstAttemptPassRate}%</h3>

        <p>First-attempt pass rate</p>

      </div>

      <div class="metric">

        <h3>${report.summary.eventualPassRate}%</h3>

        <p>Eventual pass rate (including recovered tests)</p>

      </div>

    </div>


    <p>

      Retried: ${report.summary.retried}

      &nbsp; | &nbsp;

      Skipped retries: ${report.summary.skippedRetries}

    </p>

  </section>



  <section class="section">

    <h2>Test Case Results</h2>

    ${testCasesHtml}

  </section>



  ${report.failureAnalysis ? `

    <section class="section">

      <h2>AI Failure Analysis</h2>

      <div class="assessment">

        <strong>Overall assessment:</strong>

        ${escapeHtml(report.failureAnalysis.overallAssessment)}

      </div>

      ${diagnosesHtml}

    </section>

  ` : ""}



  ${report.recovery ? `

    <section class="section">

      <h2>Recovery Decisions</h2>

      <p>${escapeHtml(report.recovery.summary)}</p>

      <table>

        <thead>

          <tr>
            <th>Test ID</th>
            <th>Retry?</th>
            <th>Reason</th>
            <th>Maximum Attempts</th>
          </tr>

        </thead>

        <tbody>

          ${recoveryHtml}

        </tbody>

      </table>

    </section>

  ` : ""}



  <footer class="footer">

    Generated by TestForge Autonomous Testing Agent

  </footer>


</div>

</body>

</html>

`;

}