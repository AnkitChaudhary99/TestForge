import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { TestReport } from "../../schemas/report.schema.js";

import { generateHtmlReport } from "./html-reporter.js";


const currentFile = fileURLToPath(import.meta.url);

const currentDir = path.dirname(currentFile);


const REPORTS_DIRECTORY = path.resolve(
  currentDir,
  "../../../../../storage/reports"
);


export interface SavedReport {
  reportId: string;
  jsonPath: string;
  htmlPath: string;
}


export async function saveTestReport(
  report: TestReport
): Promise<SavedReport> {

  // Validate report ID before using it in filenames.
  if (!/^[a-f0-9-]{36}$/i.test(report.reportId)) {
    throw new Error("Invalid report ID.");
  }


  await fs.mkdir(REPORTS_DIRECTORY, {
    recursive: true,
  });


  const jsonPath = path.join(
    REPORTS_DIRECTORY,
    `${report.reportId}.json`
  );


  const htmlPath = path.join(
    REPORTS_DIRECTORY,
    `${report.reportId}.html`
  );


  const jsonContent = JSON.stringify(
    report,
    null,
    2
  );


  const htmlContent = generateHtmlReport(report);


  // Write temporary files first.
  const jsonTempPath = `${jsonPath}.tmp`;

  const htmlTempPath = `${htmlPath}.tmp`;


  try {

    await fs.writeFile(
      jsonTempPath,
      jsonContent,
      "utf-8"
    );


    await fs.writeFile(
      htmlTempPath,
      htmlContent,
      "utf-8"
    );


    // Rename temporary files after successful writes.
    await fs.rename(jsonTempPath, jsonPath);

    await fs.rename(htmlTempPath, htmlPath);


  } catch (error) {

    await Promise.allSettled([
      fs.rm(jsonTempPath, { force: true }),
      fs.rm(htmlTempPath, { force: true }),
    ]);

    throw error;
  }


  console.log("\nReports saved successfully.");

  console.log("JSON:", jsonPath);

  console.log("HTML:", htmlPath);


  return {
    reportId: report.reportId,
    jsonPath,
    htmlPath,
  };
}