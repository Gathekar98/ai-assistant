# AI Assistant

A full-stack AI-powered assistant built using React, Node.js, Express.js, and Google Gemini API.

The project demonstrates practical LLM integration with a ChatGPT-style interface, real-time streaming responses, conversation history, web search, and Retrieval-Augmented Generation (RAG) for PDF-based question answering.

## Features

- AI-powered conversations using Google Gemini API
- Real-time streaming AI responses
- Conversation history with local storage
- Automatic chat title generation
- Web search integration using Tavily API
- PDF upload and text extraction
- PDF-based question answering using Retrieval-Augmented Generation (RAG)
- Document chunking for efficient information retrieval
- Semantic search using locally generated text embeddings
- Cosine similarity for retrieving relevant document chunks
- Similarity threshold filtering to improve retrieval relevance
- Context-aware responses based on uploaded documents
- Fallback handling when relevant document information is unavailable
- Markdown rendering
- Syntax-highlighted code blocks
- Copy AI responses and code snippets
- Retry failed responses
- Responsive chat interface

## Tech Stack

### Frontend
- React
- JavaScript
- Vite
- CSS
- React Markdown
- React Syntax Highlighter

### Backend
- Node.js
- Express.js
- Google Gemini API
- Tavily Search API
- Multer
- pdf-parse

### AI & RAG
- Large Language Models (LLMs)
- Retrieval-Augmented Generation (RAG)
- Hugging Face Transformers.js
- Text Embeddings
- Semantic Search
- Cosine Similarity
- Document Chunking

### Tools
- Git
- GitHub
- VS Code

## Project Structure

```text
ai-assistant/
├── backend/
│   ├── server.js
│   ├── package.json
│   └── .env
├── src/
│   ├── App.jsx
│   ├── App.css
│   ├── index.css
│   └── main.jsx
├── public/
├── package.json
└── README.md
```

## How It Works

### AI Chat
Users send messages through the React interface. The Express backend processes requests and uses Google Gemini API to generate streaming responses.

### Web Search
For search-related questions, the backend retrieves relevant results through Tavily and provides them as context to Gemini.

### PDF-Based RAG
1. Users upload a PDF document.
2. The backend extracts text using pdf-parse.
3. Extracted text is divided into smaller chunks.
4. Hugging Face Transformers.js generates embeddings locally.
5. When a user asks a question, the system generates a question embedding.
6. Cosine similarity identifies relevant document chunks.
7. Similarity threshold filtering removes less relevant chunks.
8. Retrieved content is passed to Gemini to generate a context-aware response.

## Environment Variables

Create a `.env` file inside the `backend` directory:

```env
GEMINI_API_KEY=your_gemini_api_key
TAVILY_API_KEY=your_tavily_api_key
```

Do not commit your `.env` file or expose API keys publicly.

## Project Purpose

This project was developed as a hands-on learning experience to explore Generative AI, LLM integration, prompt engineering, embeddings, semantic search, and Retrieval-Augmented Generation through practical implementation.
