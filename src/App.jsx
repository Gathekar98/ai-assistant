import { useState, useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import "./App.css";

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

  // Input reference for automatic focus
  const inputRef = useRef(null);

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

  const messages = activeConversation?.messages || [];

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
        "http://localhost:5000/generate-title",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: chatMessages,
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

  // Copy complete AI response
  const handleCopyResponse = async (content, messageId) => {
    try {
      await navigator.clipboard.writeText(content);

      setCopiedMessageId(messageId);

      setTimeout(() => {
        setCopiedMessageId(null);
      }, 1500);
    } catch (error) {
      console.error("Unable to copy response:", error);
    }
  };

  // Send message to Gemini
  const handleSend = async () => {
    const messageToSend = input.trim();

    if (!messageToSend || loading) return;

    setLastFailedMessage("");

    // Use existing conversation or create a new ID
    const chatId = activeChatId || crypto.randomUUID();

    // Decide whether this conversation needs an AI title
    const userMessageCount = messages.filter(
      (msg) => msg.role === "user"
    ).length;

    const shouldGenerateTitle =
      !activeConversation || userMessageCount === 1;

    const userMessage = {
      role: "user",
      content: messageToSend,
    };

    const assistantMessage = {
      role: "assistant",
      content: "",
    };

    if (!activeChatId) {
      setActiveChatId(chatId);
    }

    // Add user and assistant messages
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
          title: messageToSend.slice(0, 40),
          messages: [userMessage, assistantMessage],
        },
        ...prev,
      ];
    });

    setInput("");
    setLoading(true);

    try {
      const response = await fetch(
        "http://localhost:5000/chat",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: messageToSend,
            history: messages,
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

      // Read web search sources from backend response header
      let sources = [];

      const sourcesHeader = response.headers.get("X-Chat-Sources");

      if (sourcesHeader) {
        try {
          // Decode Base64 safely, including Unicode characters
          const binary = atob(sourcesHeader);

          const bytes = Uint8Array.from(
            binary,
            (character) => character.charCodeAt(0)
          );

          const decodedSources = new TextDecoder().decode(bytes);

          sources = JSON.parse(decodedSources);
        } catch (error) {
          console.error("Failed to read search sources:", error);
        }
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

          setConversations((prev) =>
            prev.map((chat) =>
              chat.id === chatId
                ? {
                    ...chat,
                    messages: chat.messages.map(
                      (msg, index) =>
                        index === chat.messages.length - 1
                          ? {
                              ...msg,
                              content: msg.content + chunk,
                            }
                          : msg
                    ),
                  }
                : chat
            )
          );
        }
      }

      // Process remaining decoded text
      const remainingText = decoder.decode();

      assistantResponseText += remainingText;

      if (remainingText) {
        setConversations((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.map(
                    (msg, index) =>
                      index === chat.messages.length - 1
                        ? {
                            ...msg,
                            content: msg.content + remainingText,
                          }
                        : msg
                  ),
                }
              : chat
          )
        );
      }

      // Save search source metadata
      if (sources.length > 0) {
        setConversations((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.map((msg, index) =>
                    index === chat.messages.length - 1
                      ? {
                          ...msg,
                          sources,
                        }
                      : msg
                  ),
                }
              : chat
          )
        );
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
                messages: chat.messages.map(
                  (msg, index) =>
                    index === chat.messages.length - 1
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

  // Start a new conversation
  const handleNewChat = () => {
    if (loading) return;

    setActiveChatId(null);
    setInput("");
    setLastFailedMessage("");
  };

  // Switch between conversations
  const handleSelectChat = (chatId) => {
    if (loading) return;

    setActiveChatId(chatId);
    setInput("");
    setLastFailedMessage("");
  };

  // Delete a conversation
  const handleDeleteChat = (chatId) => {
    if (loading) return;

    setConversations((prev) =>
      prev.filter((chat) => chat.id !== chatId)
    );

    if (activeChatId === chatId) {
      setActiveChatId(null);
      setInput("");
      setLastFailedMessage("");
    }
  };

  // Keyboard handling
  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="app">
      {/* Sidebar */}
      <aside className="chat-sidebar">
        <div className="sidebar-header">
          <h2>My Chats</h2>

          <button
            className="sidebar-new-chat"
            onClick={handleNewChat}
            disabled={loading}
          >
            + New Chat
          </button>
        </div>

        <div className="conversation-list">
          {conversations.length === 0 ? (
            <p className="no-chats">
              No conversations yet.
            </p>
          ) : (
            conversations.map((chat) => (
              <div
                key={chat.id}
                className={`conversation-item ${
                  activeChatId === chat.id ? "active" : ""
                }`}
              >
                <button
                  className="conversation-select"
                  onClick={() => handleSelectChat(chat.id)}
                  disabled={loading}
                >
                  <span>{chat.title}</span>
                </button>

                <button
                  className="delete-chat-button"
                  onClick={() => handleDeleteChat(chat.id)}
                  disabled={loading}
                  title="Delete conversation"
                >
                  <span>×</span>
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat */}
      <div className="chat-container">
        <header className="chat-header">
          <div>
            <h1>AI Chatbot</h1>
            <p>Your personal AI assistant</p>
          </div>

          <button
            className="new-chat-button"
            onClick={handleNewChat}
            disabled={loading}
          >
            + New Chat
          </button>
        </header>

        <div className="chat-messages">
          {messages.length === 0 ? (
            <div className="empty-state">
              <h2>Welcome!</h2>
              <p>
                Start a conversation with your AI assistant.
              </p>
            </div>
          ) : (
            messages.map((message, index) => (
              <div
                key={`${activeChatId}-${index}`}
                className={`message ${message.role}`}
              >
                <span className="message-role">
                  {message.role === "user" ? "You" : "AI"}
                </span>

                <div className="markdown-content">
                  {message.content ? (
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        // Open links in a new tab
                        a: ({ node, ...props }) => (
                          <a
                            {...props}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        ),

                        // Render fenced code blocks
                        pre: ({ children }) => {
                          const codeElement = Array.isArray(children)
                            ? children[0]
                            : children;

                          if (codeElement?.type === "code") {
                            const className =
                              codeElement.props?.className || "";

                            const match =
                              /language-([\w-]+)/.exec(className);

                            const language = match?.[1] || "text";

                            return (
                              <CodeBlock language={language}>
                                {codeElement.props?.children ?? ""}
                              </CodeBlock>
                            );
                          }

                          return <pre>{children}</pre>;
                        },
                      }}
                    >
                      {message.content}
                    </ReactMarkdown>
                  ) : loading &&
                    message.role === "assistant" &&
                    index === messages.length - 1 ? (
                    <div className="typing-indicator">
                      <span></span>
                      <span></span>
                      <span></span>
                    </div>
                  ) : null}
                </div>

                {/* Copy complete AI response */}
                {message.role === "assistant" &&
                  message.content &&
                  !message.content.startsWith("Error:") && (
                    <button
                      type="button"
                      className="copy-response-button"
                      onClick={() =>
                        handleCopyResponse(
                          message.content,
                          `${activeChatId}-${index}`
                        )
                      }
                    >
                      {copiedMessageId === `${activeChatId}-${index}`
                        ? "Copied!"
                        : "Copy response"}
                    </button>
                  )}
              </div>
            ))
          )}

          {/* Retry button */}
          {lastFailedMessage && !loading && (
            <button
              className="retry-button"
              onClick={() => {
                setInput(lastFailedMessage);
                setLastFailedMessage("");
                inputRef.current?.focus();
              }}
            >
              <span className="retry-icon">↻</span>
              Retry
            </button>
          )}
        </div>

        {/* Chat input */}
        <div className="chat-input-container">
          <input
            ref={inputRef}
            type="text"
            placeholder="Type your message..."
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
          />

          <button
            onClick={handleSend}
            disabled={!input.trim() || loading}
          >
            {loading ? "Sending..." : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;