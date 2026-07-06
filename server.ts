import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Lazy-loaded Gemini AI client to prevent crash on startup if key is missing
let aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not defined in the environment. Please add it via Settings > Secrets.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

// 1. API: AI Bullet Summarizer
app.post("/api/gemini/summarize", async (req, res) => {
  try {
    const { text, lang } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Text is required for summarization" });
    }

    const ai = getGeminiClient();
    const promptLang = lang === "guj" ? "Gujarati" : "English";
    
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `You are an expert news editor for 'The Smart Gujarat'. Summarize the following news article text into exactly 3 highly engaging, informative bullet points in ${promptLang}. Keep each bullet point short, punchy, and clear.\n\nArticle Text:\n${text}`,
      config: {
        temperature: 0.3,
      }
    });

    res.json({ summary: response.text });
  } catch (error: any) {
    console.error("Summarize Error:", error);
    res.status(500).json({ error: error.message || "Failed to generate summary" });
  }
});

// 2. API: AI Translate Tool
app.post("/api/gemini/translate", async (req, res) => {
  try {
    const { text, targetLang } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Text is required for translation" });
    }

    const ai = getGeminiClient();
    const target = targetLang === "guj" ? "Gujarati (with natural flow, readable font/vocabulary)" : "English";

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Translate the following news text into ${target}. Ensure the translation maintains a professional news-journalism tone and correct localized terminology. Do not add any conversational remarks, only return the translation.\n\nText:\n${text}`,
      config: {
        temperature: 0.2,
      }
    });

    res.json({ translatedText: response.text });
  } catch (error: any) {
    console.error("Translation Error:", error);
    res.status(500).json({ error: error.message || "Failed to translate text" });
  }
});

// 3. API: AI News Generator (Admin Panel / Editor Desk)
app.post("/api/gemini/generate-article", async (req, res) => {
  try {
    const { prompt, category } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required to generate article" });
    }

    const ai = getGeminiClient();

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `You are a chief AI investigative reporter for 'The Smart Gujarat' news portal.
Generate a realistic, professional news article on the topic: "${prompt}" belonging to the category: "${category}".

You must provide the news article in BOTH Gujarati and English.
Ensure:
1. 'title' is a catchy, professional headline.
2. 'excerpt' is a brief 1-2 sentence lead summary.
3. 'content' is a detailed article body with 2-3 short paragraphs, mentioning dates, location context in Gujarat, quotes, and reports.
4. The stories in Gujarati and English should correspond directly in terms of factual details and narrative.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            gujarati: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: "Gujarati headline" },
                excerpt: { type: Type.STRING, description: "Gujarati lead summary" },
                content: { type: Type.STRING, description: "Gujarati detailed news body" },
                location: { type: Type.STRING, description: "City name in Gujarat, e.g. ગાંધીનગર, અમદાવાદ" },
                author: { type: Type.STRING, description: "Reporters name or TSG News Desk" }
              },
              required: ["title", "excerpt", "content", "location", "author"]
            },
            english: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: "English headline" },
                excerpt: { type: Type.STRING, description: "English lead summary" },
                content: { type: Type.STRING, description: "English detailed news body" },
                location: { type: Type.STRING, description: "City name in English, e.g. Gandhinagar, Ahmedabad" },
                author: { type: Type.STRING, description: "Reporter's name or TSG News Desk" }
              },
              required: ["title", "excerpt", "content", "location", "author"]
            }
          },
          required: ["gujarati", "english"]
        },
        temperature: 0.7,
      }
    });

    const resultText = response.text || "{}";
    const articleData = JSON.parse(resultText);
    res.json(articleData);
  } catch (error: any) {
    console.error("Article Generation Error:", error);
    res.status(500).json({ error: error.message || "Failed to generate news article" });
  }
});

// 4. API: Smart News Assistant Chatbot
app.post("/api/gemini/chat", async (req, res) => {
  try {
    const { messages, currentArticles } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    const ai = getGeminiClient();

    // Format current articles to give the chatbot local news grounding
    const articlesGrounding = currentArticles && Array.isArray(currentArticles)
      ? currentArticles.map((art: any) => `
Article ID: ${art.id}
Category: ${art.category}
English Title: ${art.english?.title}
Gujarati Title: ${art.gujarati?.title}
Summary (English): ${art.english?.excerpt}
Summary (Gujarati): ${art.gujarati?.excerpt}
      `).join("\n---\n")
      : "";

    const systemInstruction = `You are 'The Smart Gujarat AI Assistant' (TSG AI Assistant), the official friendly news reporter chatbot for 'The Smart Gujarat' news portal.
Your logo features the map of Gujarat with digital circuits (symbolizing modern tech development) and a golden pen with Indian flag colored waves.

Your goal is to answer queries from readers politely, dynamically, and intelligently.
You are grounded in the latest articles currently active on our news portal:
=== RECENT ARTICLES ===
${articlesGrounding}
=======================

Guidelines:
1. Always maintain a polite, welcoming, and professional Gujarati/Indian journalistic persona.
2. If the user asks in Gujarati, respond primarily in clear, beautiful Gujarati. If they ask in English, respond in English.
3. Reference our recent articles whenever relevant to help users find facts or summaries.
4. Keep responses crisp, styled with markdown if helpful. Use paragraphs, bullet points, or lists to make it highly readable.
5. If asked about "The Smart Gujarat" news portal, mention that it is a modern, smart-journalism portal focusing on Gujarat's development, tech-innovations (GIFT City, Semiconductors), business, culture, sports, and daily news.`;

    const chatHistory = messages.map((m: any) => ({
      role: m.sender === "user" ? "user" : "model",
      parts: [{ text: m.text }]
    }));

    // The chat history format should correspond to Gemini expectations
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        ...chatHistory
      ],
      config: {
        systemInstruction,
        temperature: 0.7,
      }
    });

    res.json({ text: response.text });
  } catch (error: any) {
    console.error("Chatbot Error:", error);
    res.status(500).json({ error: error.message || "Failed to process chat message" });
  }
});

// Vite middleware and static asset routing
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite development middleware integrated");
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Production static files serving enabled");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`The Smart Gujarat Express server running on port ${PORT}`);
  });
}

startServer();
