import { useEffect, useRef } from "react";
import { markMatchingSentences } from "../citations";
import Icon from "./Icon";

function pageLabel({ pageStart, pageEnd }) {
  if (!pageStart) return "";

  return pageEnd && pageEnd !== pageStart
    ? `Pages ${pageStart}–${pageEnd}`
    : `Page ${pageStart}`;
}

function Passage({ passage, answer, selected }) {
  const ref = useRef(null);
  const parts = markMatchingSentences(passage.content, answer);

  // "selected" is a new object on every citation click, so clicking the
  // same citation twice scrolls to it again
  useEffect(() => {
    if (!selected) return;

    const target = ref.current.querySelector("mark") || ref.current;
    target.scrollIntoView({ block: "center" });
  }, [selected]);

  return (
    <li ref={ref} className={`passage ${selected ? "selected" : ""}`}>
      <div className="passage-heading">
        <span className="passage-number">{passage.number}</span>
        <span>{pageLabel(passage)}</span>
      </div>

      <p>
        {parts.map((part, index) =>
          part.marked ? <mark key={index}>{part.text}</mark> : part.text
        )}
      </p>
    </li>
  );
}

function hostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function SourcesPanel({
  document,
  question,
  answer,
  passages,
  webSources,
  selectedCitation,
  onClose,
}) {
  const isEmpty = passages.length === 0 && webSources.length === 0;

  return (
    <aside className="sources-panel" aria-label="Sources">
      <div className="panel-header">
        <div className="panel-title">
          <h2>{document ? document.filename : "Sources"}</h2>
          {document && (
            <p>
              {document.pages} {document.pages === 1 ? "page" : "pages"}
            </p>
          )}
        </div>

        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Close sources"
        >
          <Icon name="close" />
        </button>
      </div>

      <div className="panel-body">
        {question && !isEmpty && (
          <p className="panel-question">For “{question}”</p>
        )}

        {passages.length > 0 && (
          <section>
            <h3>From your PDF</h3>
            <ul className="source-list">
              {passages.map((passage) => (
                <Passage
                  key={passage.number}
                  passage={passage}
                  answer={answer}
                  selected={
                    selectedCitation?.number === passage.number
                      ? selectedCitation
                      : null
                  }
                />
              ))}
            </ul>
          </section>
        )}

        {webSources.length > 0 && (
          <section>
            <h3>From the web</h3>
            <ul className="source-list">
              {webSources.map((source) => (
                <li key={source.url}>
                  <a
                    className="web-source"
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="web-source-title">{source.title}</span>
                    <span className="web-source-host">
                      {hostname(source.url)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isEmpty && (
          <p className="panel-empty">
            {question
              ? "This answer didn't use any PDF passages or web pages."
              : document
                ? "Ask a question and the passages behind the answer will appear here."
                : "Attach a PDF or ask about something recent. The passages and web pages behind each answer will appear here."}
          </p>
        )}
      </div>
    </aside>
  );
}

export default SourcesPanel;
