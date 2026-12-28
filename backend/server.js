
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");
const { GoogleGenAI } = require("@google/genai");

// Load environment variables
dotenv.config({
  path: path.join(__dirname, ".env"),
});

const app = express();

// Middleware
app.use(
  cors({
    exposedHeaders: ["X-Chat-Sources"],
  })
);
app.use(express.json());

// Initialize Gemini
if (!process.env.GEMINI_API_KEY) {
  console.error("Gemini API key is missing. Check your .env file.");
  process.exit(1);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// Check whether a question needs live web information
function shouldSearchWeb(message) {
  const searchPatterns = [
    /\b(latest|current|currently|today|tonight|tomorrow|yesterday|recent|recently|this week|this month|this year)\b/i,
    /\b(news|weather|stock price|share price|crypto price|exchange rate|live score)\b/i,
    /\b(search|look up|find|browse|research)\b/i,
    /\b(link|links|website|websites|official site|source|sources|reference|references|url|urls)\b/i,
    /\b(job openings|job opening|vacancies|vacancy|hiring|recruitment|career openings)\b/i,
    /\b(compare|comparison|best .* (in|for|under)|top \d+)\b/i,
  ];

  return searchPatterns.some((pattern) => pattern.test(message));
}

// Search the web using Tavily
async function searchWeb(query) {
  if (!process.env.TAVILY_API_KEY) {
    throw new Error("Tavily API key is missing.");
  }

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.TAVILY_API_KEY}`,
    },
    body: JSON.stringify({
      query,
      search_depth: "basic",
      max_results: 5,
      include_answer: false,
      include_usage: true,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Tavily API error (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();

  return (data.results || [])
    .filter(
      (result) =>
        typeof result.title === "string" &&
        typeof result.url === "string" &&
        result.url.startsWith("https://")
    )
    .map((result) => ({
      title: result.title,
      url: result.url,
      content: result.content || "",
    }));
}

// GET API - Check backend
app.get("/", (req, res) => {
  res.send("AI Chatbot Backend is running!");
});

// POST API - Gemini Chat with live web search
app.post("/chat", async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        error: "Please enter a message.",
      });
    }

    // Prepare previous conversation
    const previousMessages = Array.isArray(history)
      ? history
          .filter(
            (item) =>
              ["user", "assistant"].includes(item.role) &&
              typeof item.content === "string"
          )
          .slice(-10)
          .map((item) => ({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: item.content }],
          }))
      : [];

    let searchResults = [];
    let finalMessage = message;

    // Automatically search when the question needs current information
    if (shouldSearchWeb(message)) {
      try {
        console.log("Searching the web for:", message);

        searchResults = await searchWeb(message);

        console.log(
          `Tavily returned ${searchResults.length} search results.`
        );
      } catch (searchError) {
        // Search is optional. Continue with Gemini if it fails.
        console.error("Web search failed:", searchError.message);
      }
    }

    // Add search results to Gemini's prompt
    if (searchResults.length > 0) {
      const searchContext = searchResults
        .map(
          (result, index) => `
            [${index + 1}] ${result.title}
            URL: ${result.url}
            Information: ${result.content}
            `
                    )
                    .join("\n");

                  finalMessage = `
            User's question:
            ${message}

            Current web search results:
            ${searchContext}

            Instructions:
            - Use these search results to answer the user's question.
            - Add descriptive Markdown links naturally within your answer.
            - Use the website or article title as the clickable link text.
            - Example: [React 19 release announcement](https://react.dev/blog/2024/12/05/react-19).
            - Only use URLs provided in the search results.
            - Link the relevant information directly to its source.
            - Do not use numbered citations like [1], [2], [3].
            - Do not create a separate numbered sources list.
            - Do not invent facts, URLs, or publication dates.
            - If the sources do not contain enough information, say so.
            - Explain information clearly and naturally.
            `;
    }

    // Prepare Gemini conversation
    const conversation = [
      ...previousMessages,
      {
        role: "user",
        parts: [{ text: finalMessage }],
      },
    ];

    const models = [
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ];

    let stream;

    for (const model of models) {
      try {
        stream = await ai.models.generateContentStream({
          model,
          contents: conversation,
        });

        break;
      } catch (error) {
        console.error(`${model} failed:`, error.message);
      }
    }

    if (!stream) {
      throw new Error("All Gemini models are currently unavailable.");
    }

    // Send source information in a response header
    // React will read this in our next step.
    if (searchResults.length > 0) {
      res.setHeader(
        "X-Chat-Sources",
        Buffer.from(JSON.stringify(searchResults)).toString("base64")
      );
    }

    // Preserve the existing plain-text streaming response
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");

    for await (const chunk of stream) {
      const text = chunk.text;

      if (text) {
        res.write(text);
      }
    }

    res.end();
  } catch (error) {
    console.error("Streaming API Error:", error);

    if (res.headersSent) {
      res.end("\n\n[Response interrupted. Please try again.]");
    } else {
      res.status(500).json({
        error: error.message || "Failed to generate AI response.",
      });
    }
  }
});

// POST API - Generate conversation title
app.post("/generate-title", async (req, res) => {
  try {
    const { messages } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "Conversation messages are required.",
      });
    }

    const conversationText = messages
      .filter((msg) => ["user", "assistant"].includes(msg.role))
      .map((msg) => `${msg.role}: ${msg.content}`)
      .join("\n");

    const prompt = `
      Read this conversation and generate a short, meaningful title.

      Rules:
      - Understand the main topic of the conversation.
      - Keep the title between 3 and 6 words.
      - Do not use quotation marks.
      - Do not write an explanation.
      - Return only the title.

      Conversation:
      ${conversationText}
    `;

    const models = [
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ];

    let result;

    for (const model of models) {
      try {
        result = await ai.models.generateContent({
          model,
          contents: prompt,
        });

        break;
      } catch (error) {
        console.error(
          `${model} title generation failed:`,
          error.message
        );
      }
    }

    if (!result) {
      throw new Error("Unable to generate conversation title.");
    }

    res.json({
      title: result.text.trim(),
    });
  } catch (error) {
    console.error("Title Generation Error:", error);

    res.status(500).json({
      error: "Failed to generate conversation title.",
    });
  }
});

// Start server
const PORT = 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
