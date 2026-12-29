import { useContext, useEffect, useEffectEvent, useState } from "react";
import { PhotoContext } from "../photos";
import ImageGrid from "./ImageGrid";

// Searches in progress, so one subject is never requested twice at once
const requests = new Map();

function loadPhotos(apiUrl, subject) {
  if (!requests.has(subject)) {
    const request = fetch(
      `${apiUrl}/photos?subject=${encodeURIComponent(subject)}`
    )
      .then((response) => {
        if (!response.ok) throw new Error(`Status ${response.status}`);
        return response.json();
      })
      .then((data) => data.images)
      .finally(() => requests.delete(subject));

    requests.set(subject, request);
  }

  return requests.get(subject);
}

function AnswerPhotos({ subject }) {
  const { apiUrl, saved, onPhotosFound } = useContext(PhotoContext);
  const [failed, setFailed] = useState(false);

  const images = saved?.[subject];
  const isMissing = !images;

  const handleFound = useEffectEvent((found) => onPhotosFound(subject, found));

  useEffect(() => {
    if (!isMissing) return;

    let ignore = false;

    loadPhotos(apiUrl, subject)
      .then((found) => {
        if (!ignore) handleFound(found);
      })
      .catch((error) => {
        console.error("Photo search failed:", error);
        if (!ignore) setFailed(true);
      });

    return () => {
      ignore = true;
    };
  }, [apiUrl, subject, isMissing]);

  // The answer still makes sense without photos, so failures stay quiet
  if (failed || images?.length === 0) return null;

  return (
    <div className="answer-photos">
      {images ? (
        <ImageGrid images={images} />
      ) : (
        <div className="image-grid" role="status" aria-label="Finding photos">
          <div className="photo-placeholder" />
          <div className="photo-placeholder" />
        </div>
      )}
    </div>
  );
}

export default AnswerPhotos;
