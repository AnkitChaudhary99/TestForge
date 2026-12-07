import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;

export const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export function getGeminiClient(): GoogleGenAI {
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing.");
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 120000,
    },
  });
}

export async function generateText(prompt: string): Promise<string> {
  const ai = getGeminiClient();

  console.log("Sending request to Gemini...");

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
  });

  console.log("Gemini response received.");

  if (!response.text) {
    throw new Error("Gemini returned an empty response.");
  }

  return response.text;
}