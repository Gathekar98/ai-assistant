import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import Icon from "./components/Icon";
import AnswerPhotos from "./components/AnswerPhotos";
import ImageGrid from "./components/ImageGrid";
import SourcesPanel from "./components/SourcesPanel";
import { citationNumber, remarkCitations } from "./citations";
import { PhotoContext, remarkPhotos, removePhotoMarkers } from "./photos";
import "./App.css";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const NO_MESSAGES = [];

// Below this width the side panels open on top of the chat
const NARROW_SCREEN = "(max-width: 1000px)";

// Read a base64 JSON list from a response header
function readListHeader(response, name) {
  const header = response.headers.get(name);

  if (!header) return [];

  try {
    const bytes = Uint8Array.from(atob(header), (character) =>
      character.charCodeAt(0)
    );

    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    console.error(`Failed to read ${name}:`, error);
    return [];
  }
}

// Reusable code block with syntax highlighting and copy button
function CodeBlock({ language, children }) {
  const [copied, setCopied] = useState(false);

  const code = String(children).replace(/\n$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("Unable to copy code:", error);
    }
  };

  return (
    <div className="code-block-wrapper">
      <div className="code-block-header">
        <span>{language || "code"}</span>
        <button
          type="button"
          className="copy-code-button"
          onClick={handleCopy}
        >
          {copied ? "Copied!" : "Copy code"}
        </button>
      </div>

      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        PreTag="div"
        customStyle={{
          margin: 0,
          padding: "16px",
          background: "transparent",
          fontSize: "13px",
          lineHeight: "1.6",
          overflowX: "auto",
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

// A PDF attached to a message, or waiting to be sent
function Attachment({ attachment, status, onRemove }) {
  return (
    <div className="attachment">
      <Icon name="sources" />

      <div className="attachment-details">
        <span className="attachment-name">{attachment.filename}</span>
        <span className="attachment-status">
          {attachment.pages} {attachment.pages === 1 ? "page" : "pages"}
          {status && ` · ${status}`}
        </span>
      </div>

      {onRemove && (
        <button
          type="button"
          className="icon-button"
          onClick={onRemove}
          aria-label={`Remove ${attachment.filename}`}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}

// Called with a passage number when a citation is clicked
const CiteContext = createContext(() => {});

function AnswerLink({ href, children }) {
  const onCite = useContext(CiteContext);
  const number = citationNumber(href);

  if (number) {
    return (
      <button
        type="button"
        className="citation"
        onClick={() => onCite(number)}
        aria-label={`Show passage ${number}`}
      >
        {number}
      </button>
    );
  }

  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function AnswerPre({ children }) {
  const codeElement = Array.isArray(children) ? children[0] : children;
  const className = codeElement?.props?.className || "";
  const language = /language-([\w-]+)/.exec(className)?.[1] || "text";

  return (
    <CodeBlock language={language}>
      {codeElement?.props?.children ?? ""}
    </CodeBlock>
  );
}

// Kept outside the component so answers are not rebuilt on every keystroke
const ANSWER_COMPONENTS = {
  a: AnswerLink,
  pre: AnswerPre,
  "answer-photos": AnswerPhotos,
};

// AI answer with code blocks, links and clickable passage citations
function Answer({ message, onCite, onPhotosFound }) {
  return (
    <CiteContext value={onCite}>
      <PhotoContext
        value={{ apiUrl: API_URL, saved: message.photos, onPhotosFound }}
      >
        <ReactMarkdown
          remarkPlugins={[
            remarkGfm,
            [remarkCitations, { passageCount: message.passages?.length || 0 }],
            remarkPhotos,
          ]}
          components={ANSWER_COMPONENTS}
        >
          {message.content}
        </ReactMarkdown>
      </PhotoContext>
    </CiteContext>
  );
}

function App() {
  // Load saved conversations
  const [conversations, setConversations] = useState(() => {
    try {
      const saved = localStorage.getItem("conversations");
      return saved ? JSON.parse(saved) : [];
    } catch (error) {
      console.error("Failed to load conversations:", error);
      return [];
    }
  });

  // Restore previously active conversation
  const [activeChatId, setActiveChatId] = useState(() => {
    try {
      return localStorage.getItem("activeChatId") || null;
    } catch {
      return null;
    }
  });

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastFailedMessage, setLastFailedMessage] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState(null);

  // Attachment states
  const [uploadedDocument, setUploadedDocument] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // Side panels
  const [chatsOpen, setChatsOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(
    () =>
      conversations.some((chat) => chat.id === activeChatId) &&
      !window.matchMedia(NARROW_SCREEN).matches
  );

  // Answer picked by the user. The latest answer is shown when this is null.
  const [selectedAnswerId, setSelectedAnswerId] = useState(null);
  const [selectedCitation, setSelectedCitation] = useState(null);

  // References
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const messagesRef = useRef(null);
  const followRef = useRef(true);

  // Focus input when AI finishes responding
  useEffect(() => {
    if (!loading) {
      inputRef.current?.focus();
    }
  }, [loading, activeChatId]);

  // Get currently selected conversation
  const activeConversation = conversations.find(
    (chat) => chat.id === activeChatId
  );

  const messages = activeConversation?.messages || NO_MESSAGES;

  // Work out what the sources panel should show
  const latestAnswer = messages.findLast((msg) => msg.role === "assistant");
  const shownAnswer =
    messages.find((msg) => msg.id && msg.id === selectedAnswerId) ||
    latestAnswer;
  const shownIndex = messages.indexOf(shownAnswer);
  const shownQuestion =
    shownIndex > 0 ? messages[shownIndex - 1].content : "";
  const shownDocument =
    messages
      .slice(0, shownIndex + 1)
      .findLast((msg) => msg.attachment)?.attachment ||
    (messages.length === 0 ? uploadedDocument : null);

  // Close the panels when the window becomes too narrow to fit them
  useEffect(() => {
    const query = window.matchMedia(NARROW_SCREEN);

    const handleChange = () => {
      if (!query.matches) return;

      setChatsOpen(false);
      setSourcesOpen(false);
    };

    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

  // Follow new text, unless the user has scrolled up to read
  useEffect(() => {
    const element = messagesRef.current;

    if (element && followRef.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages, uploadedDocument]);

  const handleMessagesScroll = (event) => {
    const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
    followRef.current = scrollHeight - scrollTop - clientHeight < 60;
  };

  // Save conversations whenever they change
  useEffect(() => {
    try {
      localStorage.setItem(
        "conversations",
        JSON.stringify(conversations)
      );
    } catch (error) {
      console.error("Failed to save conversations:", error);
    }
  }, [conversations]);

  // Save active conversation ID
  useEffect(() => {
    try {
      if (activeChatId) {
        localStorage.setItem("activeChatId", activeChatId);
      } else {
        localStorage.removeItem("activeChatId");
      }
    } catch (error) {
      console.error("Failed to save active chat:", error);
    }
  }, [activeChatId]);

  // Generate AI conversation title
  const generateChatTitle = async (chatId, chatMessages) => {
    try {
      const response = await fetch(
        `${API_URL}/generate-title`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: chatMessages.map((msg) => ({
              role: msg.role,
              content: msg.content || "",
            })),
          }),
        }
      );

      if (!response.ok) {
        throw new Error("Failed to generate chat title.");
      }

      const data = await response.json();
      const generatedTitle = data.title?.trim();

      if (generatedTitle) {
        setConversations((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? { ...chat, title: generatedTitle }
              : chat
          )
        );
      }
    } catch (error) {
      console.error("Title generation error:", error);
    }
  };

  // Keep an answer's photos with the chat, so they are only searched once
  const handlePhotosFound = (messageId, subject, images) => {
    setConversations((prev) =>
      prev.map((chat) =>
        chat.messages.some((msg) => msg.id === messageId)
          ? {
              ...chat,
              messages: chat.messages.map((msg) =>
                msg.id === messageId
                  ? { ...msg, photos: { ...msg.photos, [subject]: images } }
                  : msg
              ),
            }
          : chat
      )
    );
  };

  // Copy complete AI response
  const handleCopyResponse = async (content, messageId) => {
    try {
      await navigator.clipboard.writeText(removePhotoMarkers(content));

      setCopiedMessageId(messageId);

      setTimeout(() => {
        setCopiedMessageId(null);
      }, 1500);
    } catch (error) {
      console.error("Unable to copy response:", error);
    }
  };

  // Upload a PDF document
  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    setUploadError("");

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setUploadError("Please select a PDF file.");
      event.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setUploadError("PDF size must be 10 MB or less.");
      event.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("pdf", file);

    setUploading(true);

    try {
      const response = await fetch(
        `${API_URL}/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "File upload failed.");
      }

      // Verify that backend returned a document ID
      if (!data.documentId) {
        throw new Error(
          "Document ID was not returned by the backend."
        );
      }

      // Store document ID instead of the complete PDF text
      setUploadedDocument({
        documentId: data.documentId,
        filename: data.filename,
        pages: data.pages,
      });

      console.log("File uploaded successfully:", data.filename);
      console.log("Document ID:", data.documentId);
    } catch (error) {
      console.error("File upload error:", error);
      setUploadError(error.message);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  // Send message to Gemini
  const handleSend = async () => {
    const messageToSend = input.trim();

    if (
      (!messageToSend && !uploadedDocument) ||
      loading ||
      uploading
    ) {
      return;
    }

    // Backend requires a non-empty question
    if (!messageToSend) {
      setUploadError("Please enter a question about your PDF.");
      return;
    }

    setLastFailedMessage("");

    const chatId = activeChatId || crypto.randomUUID();

    const userMessageCount = messages.filter(
      (msg) => msg.role === "user"
    ).length;

    const shouldGenerateTitle =
      !activeConversation || userMessageCount === 0;

    // Include document ID in the user message attachment
    const userMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: messageToSend,
      attachment: uploadedDocument
        ? {
            documentId: uploadedDocument.documentId,
            filename: uploadedDocument.filename,
            pages: uploadedDocument.pages,
          }
        : null,
    };

    const assistantMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
    };

    if (!activeChatId) {
      setActiveChatId(chatId);
    }

    // Add user and assistant messages to conversation
    setConversations((prev) => {
      const existingChat = prev.find(
        (chat) => chat.id === chatId
      );

      if (existingChat) {
        return prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  userMessage,
                  assistantMessage,
                ],
              }
            : chat
        );
      }

      return [
        {
          id: chatId,
          title:
            messageToSend.slice(0, 40) ||
            uploadedDocument?.filename ||
            "New conversation",
          messages: [userMessage, assistantMessage],
        },
        ...prev,
      ];
    });

    // Find previously attached document in this conversation
    const previousDocument = [...messages]
      .reverse()
      .find((msg) => msg.attachment?.documentId);

    // Use newly uploaded document or reuse previous document
    const documentId =
      uploadedDocument?.documentId ||
      previousDocument?.attachment?.documentId ||
      "";

    // Prepare chat history
    const history = messages.map((msg) => ({
      role: msg.role,
      content: msg.content || "",
    }));

    followRef.current = true;
    showAnswerSources(null);
    setInput("");
    setUploadedDocument(null);
    setUploadError("");
    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: messageToSend,
            history,
            documentId,
          }),
        }
      );

      if (!response.ok) {
        let errorMessage = "Something went wrong.";

        try {
          const data = await response.json();
          errorMessage = data.error || errorMessage;
        } catch {
          // Response wasn't valid JSON
        }

        throw new Error(errorMessage);
      }

      if (!response.body) {
        throw new Error(
          "Streaming is not supported by this response."
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      let assistantResponseText = "";

      // Sources arrive in the response headers, before the answer text
      const sources = readListHeader(response, "X-Chat-Sources");
      const passages = readListHeader(response, "X-Document-Passages");
      const images = readListHeader(response, "X-Chat-Images");

      // Update the correct assistant message while streaming
      const updateAssistantMessage = (content, extra = {}) => {
        setConversations((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.map((msg) =>
                    msg.id === assistantMessage.id
                      ? {
                          ...msg,
                          content,
                          ...extra,
                        }
                      : msg
                  ),
                }
              : chat
          )
        );
      };

      // Show the sources while the answer is still being written
      updateAssistantMessage("", { sources, passages, images });

      // Open the panel for the first answer only, so it stays closed if the
      // user closes it later in the chat
      if (
        shouldGenerateTitle &&
        sources.length + passages.length > 0 &&
        !window.matchMedia(NARROW_SCREEN).matches
      ) {
        setSourcesOpen(true);
      }

      // Read incoming response chunks
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        const chunk = decoder.decode(value, {
          stream: true,
        });

        if (chunk) {
          assistantResponseText += chunk;
          updateAssistantMessage(assistantResponseText);
        }
      }

      // Process remaining decoded text
      const remainingText = decoder.decode();

      if (remainingText) {
        assistantResponseText += remainingText;
        updateAssistantMessage(assistantResponseText);
      }

      // Generate AI title after response finishes
      if (shouldGenerateTitle) {
        const conversationForTitle = [
          ...messages,
          userMessage,
          {
            role: "assistant",
            content: assistantResponseText,
          },
        ];

        generateChatTitle(chatId, conversationForTitle);
      }
    } catch (error) {
      console.error("API Error:", error);

      setLastFailedMessage(messageToSend);

      setConversations((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: chat.messages.map((msg) =>
                  msg.id === assistantMessage.id
                    ? {
                        ...msg,
                        content: `Error: ${error.message}`,
                      }
                    : msg
                ),
              }
            : chat
        )
      );
    } finally {
      setLoading(false);
    }
  };

  // Pick which answer, and optionally which passage, the panel shows
  const showAnswerSources = (answerId, number = null) => {
    setSelectedAnswerId(answerId);
    setSelectedCitation(number ? { number } : null);
  };

  const handleOpenSources = (answerId, number) => {
    showAnswerSources(answerId, number);
    setSourcesOpen(true);

    if (window.matchMedia(NARROW_SCREEN).matches) setChatsOpen(false);
  };

  const closeNarrowPanels = () => {
    if (window.matchMedia(NARROW_SCREEN).matches) {
      setChatsOpen(false);
      setSourcesOpen(false);
    }
  };

  // On narrow screens only one panel can be open at a time
  const togglePanel = (panel) => {
    const isNarrow = window.matchMedia(NARROW_SCREEN).matches;

    if (panel === "chats") {
      setChatsOpen(!chatsOpen);
      if (isNarrow) setSourcesOpen(false);
    } else {
      setSourcesOpen(!sourcesOpen);
      if (isNarrow) setChatsOpen(false);
    }
  };

  // Start a new conversation
  const handleNewChat = () => {
    if (loading || uploading) return;

    showAnswerSources(null);
    closeNarrowPanels();
    setSourcesOpen(false);
    setActiveChatId(null);
    setInput("");
    setLastFailedMessage("");
    setUploadedDocument(null);
    setUploadError("");
  };

  // Switch between conversations
  const handleSelectChat = (chatId) => {
    if (loading || uploading) return;

    followRef.current = true;
    showAnswerSources(null);
    closeNarrowPanels();
    setSourcesOpen(!window.matchMedia(NARROW_SCREEN).matches);
    setActiveChatId(chatId);
    setInput("");
    setLastFailedMessage("");
    setUploadedDocument(null);
    setUploadError("");
  };

  // Delete a conversation
  const handleDeleteChat = (chatId) => {
    if (loading || uploading) return;

    setConversations((prev) =>
      prev.filter((chat) => chat.id !== chatId)
    );

    if (activeChatId === chatId) {
      setActiveChatId(null);
      setInput("");
      setLastFailedMessage("");
      setUploadedDocument(null);
      setUploadError("");
    }
  };

  // Keyboard handling
  const handleKeyDown = (event) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      handleSend();
    }
  };

  const busy = loading || uploading;
  const isWelcome = messages.length === 0;

  return (
    <div
      className="app"
      onKeyDown={(event) => {
        if (event.key === "Escape") closeNarrowPanels();
      }}
    >
      <nav className="rail" aria-label="Main">
        <button type="button" onClick={handleNewChat} disabled={busy}>
          <Icon name="plus" />
          New chat
        </button>

        <button
          type="button"
          onClick={() => togglePanel("chats")}
          aria-expanded={chatsOpen}
        >
          <Icon name="chats" />
          Chats
        </button>

        <button
          type="button"
          onClick={() => togglePanel("sources")}
          aria-expanded={sourcesOpen}
        >
          <Icon name="sources" />
          Sources
        </button>
      </nav>

      {(chatsOpen || sourcesOpen) && (
        <div className="scrim" onClick={closeNarrowPanels} />
      )}

      {chatsOpen && (
        <aside className="chats-panel" aria-label="Chats">
          <div className="panel-header">
            <h2>Chats</h2>

            <button
              type="button"
              className="icon-button"
              onClick={() => setChatsOpen(false)}
              aria-label="Close chats"
            >
              <Icon name="close" />
            </button>
          </div>

          <div className="panel-body">
            {conversations.length === 0 ? (
              <p className="panel-empty">
                No chats yet. Your conversations will be listed here.
              </p>
            ) : (
              <ul className="chat-list">
                {conversations.map((chat) => (
                  <li
                    key={chat.id}
                    className={activeChatId === chat.id ? "active" : ""}
                  >
                    <button
                      type="button"
                      className="chat-select"
                      onClick={() => handleSelectChat(chat.id)}
                      disabled={busy}
                      aria-current={activeChatId === chat.id || undefined}
                    >
                      {chat.title}
                    </button>

                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => handleDeleteChat(chat.id)}
                      disabled={busy}
                      aria-label={`Delete ${chat.title}`}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}

      <main className={`desk ${isWelcome ? "is-welcome" : ""}`}>
        {!isWelcome && (
          <header className="desk-header">
            <h1>{activeConversation.title}</h1>
          </header>
        )}

        <div
          className="messages"
          ref={messagesRef}
          onScroll={handleMessagesScroll}
        >
          <div className="column">
            {isWelcome ? (
              <div className="welcome">
                <h1>What can I help with?</h1>
                <p>No question is too silly. Some are just more fun.</p>
              </div>
            ) : (
              messages.map((message, index) => {
                const messageId = message.id || `${activeChatId}-${index}`;

                if (message.role === "user") {
                  return (
                    <div key={messageId} className="question">
                      <span className="visually-hidden">You asked:</span>
                      {message.attachment && (
                        <Attachment attachment={message.attachment} />
                      )}
                      <p>{message.content}</p>
                    </div>
                  );
                }

                const isError = message.content.startsWith("Error:");
                const isWaiting =
                  loading && !message.content && index === messages.length - 1;
                const sourceCount =
                  (message.passages?.length || 0) +
                  (message.sources?.length || 0);

                return (
                  <div
                    key={messageId}
                    className={`answer ${isError ? "error" : ""}`}
                  >
                    {isWaiting && (
                      <div
                        className="typing-indicator"
                        role="status"
                        aria-label="Writing an answer"
                      >
                        <span></span>
                        <span></span>
                        <span></span>
                      </div>
                    )}

                    <div className="markdown-content">
                      <Answer
                        message={message}
                        onCite={(number) =>
                          handleOpenSources(messageId, number)
                        }
                        onPhotosFound={(subject, images) =>
                          handlePhotosFound(messageId, subject, images)
                        }
                      />
                    </div>

                    {message.images?.length > 0 && (
                      <ImageGrid images={message.images} />
                    )}

                    {message.content && !isError && (
                      <div className="answer-actions">
                        {sourceCount > 0 && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => handleOpenSources(messageId)}
                          >
                            {sourceCount}{" "}
                            {sourceCount === 1 ? "source" : "sources"}
                          </button>
                        )}

                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            handleCopyResponse(message.content, messageId)
                          }
                        >
                          {copiedMessageId === messageId ? "Copied" : "Copy"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {lastFailedMessage && !loading && (
              <button
                type="button"
                className="retry-button"
                onClick={() => {
                  setInput(lastFailedMessage);
                  setLastFailedMessage("");
                  inputRef.current?.focus();
                }}
              >
                <Icon name="retry" size={16} />
                Retry
              </button>
            )}
          </div>
        </div>

        <div className="composer-area">
          <div className="column">
            {uploadedDocument && (
              <Attachment
                attachment={uploadedDocument}
                status="Ready to send"
                onRemove={() => setUploadedDocument(null)}
              />
            )}

            {uploading && (
              <p className="upload-note" role="status">
                Reading your PDF…
              </p>
            )}

            {uploadError && (
              <p className="upload-error" role="alert">
                {uploadError}
              </p>
            )}

            <div className="composer">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileUpload}
                disabled={busy}
                hidden
              />

              <button
                type="button"
                className="icon-button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                aria-label="Attach a PDF"
              >
                <Icon name="attach" />
              </button>

              <textarea
                ref={inputRef}
                rows={1}
                aria-label="Your question"
                placeholder={
                  uploadedDocument || messages.some((msg) => msg.attachment)
                    ? "Ask about this document"
                    : "Ask anything"
                }
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                disabled={busy}
              />

              <button
                type="button"
                className="send-button"
                onClick={handleSend}
                disabled={(!input.trim() && !uploadedDocument) || busy}
                aria-label="Send"
              >
                <Icon name="send" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {sourcesOpen && (
        <SourcesPanel
          document={shownDocument}
          question={shownQuestion}
          answer={shownAnswer?.content || ""}
          passages={shownAnswer?.passages || []}
          webSources={shownAnswer?.sources || []}
          selectedCitation={selectedCitation}
          onClose={() => setSourcesOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
