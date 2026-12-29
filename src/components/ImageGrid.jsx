import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

const BUTTON_TEXT = {
  ready: "Download",
  loading: "Downloading…",
  done: "Downloaded",
  failed: "Try again",
};

const EXTENSIONS = { "image/png": "png", "image/webp": "webp" };

function DownloadButton({ image }) {
  const [status, setStatus] = useState("ready");

  // A plain link would open the photo instead of saving it, because it is
  // on another website. Fetching it first makes the browser save the file.
  const handleDownload = async () => {
    setStatus("loading");

    try {
      const response = await fetch(image.full);

      if (!response.ok) throw new Error(`Status ${response.status}`);

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      const name = image.alt
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .slice(0, 50)
        .replace(/^-|-$/g, "");

      link.href = url;
      link.download = `${name || "photo"}.${EXTENSIONS[blob.type] || "jpg"}`;
      link.click();

      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatus("done");
    } catch (error) {
      console.error("Image download failed:", error);
      setStatus("failed");
    }
  };

  return (
    <button
      type="button"
      className="download-button"
      onClick={handleDownload}
      disabled={status === "loading"}
      aria-label={`${BUTTON_TEXT[status]}: ${image.alt}`}
    >
      <Icon name="download" size={16} />
      {BUTTON_TEXT[status]}
    </button>
  );
}

// Not every photo comes with a site to link to
function SiteLink({ image }) {
  if (!image.site) return null;

  return (
    <a href={image.page} target="_blank" rel="noopener noreferrer">
      {image.site}
    </a>
  );
}

function ImageViewer({ image, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="image-viewer"
      aria-label={image.alt}
      onClose={onClose}
      onClick={(event) => {
        // The dialog itself is only clicked outside its content
        if (event.target === ref.current) ref.current.close();
      }}
    >
      <img src={image.full} alt={image.alt} />

      <div className="image-footer">
        <SiteLink image={image} />
        <DownloadButton image={image} />
        <button
          type="button"
          className="icon-button"
          onClick={() => ref.current.close()}
          aria-label="Close"
        >
          <Icon name="close" />
        </button>
      </div>
    </dialog>
  );
}

function ImageGrid({ images }) {
  const [openImage, setOpenImage] = useState(null);
  const [brokenIds, setBrokenIds] = useState([]);

  return (
    <>
      <ul className="image-grid">
        {images
          .filter((image) => !brokenIds.includes(image.id))
          .map((image) => (
            <li key={image.id}>
              <button
                type="button"
                className="image-open"
                onClick={() => setOpenImage(image)}
              >
                <img
                  src={image.thumbnail}
                  alt={image.alt}
                  onError={() => setBrokenIds((ids) => [...ids, image.id])}
                />
              </button>

              <div className="image-footer">
                <SiteLink image={image} />
                <DownloadButton image={image} />
              </div>
            </li>
          ))}
      </ul>

      {openImage && (
        <ImageViewer image={openImage} onClose={() => setOpenImage(null)} />
      )}
    </>
  );
}

export default ImageGrid;
