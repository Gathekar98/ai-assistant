const DEFAULT_COUNT = 6;
const MAX_COUNT = 12;

const NOUN = "(?:images?|photos?|photographs?|pictures?|pics?|visuals?|wallpapers?)";
const FILLER =
  "(?:some|a|an|the|any|few|more|me|us|of|\\d+|good|nice|great|amazing|awesome|beautiful|best|cool|cute|pretty|stunning|lovely|free|hd|4k|high|quality|resolution)";

const HAS_NOUN = new RegExp(`\\b${NOUN}\\b`, "i");

// "show me ... images", "photos of ...", or a short "flower images"
const REQUESTS = [
  new RegExp(
    `\\b(?:give|show|send|share|find|get|search|suggest|bring|download|generate|create|make|draw)\\b(?:\\W+\\w+){0,8}?\\W+${NOUN}\\b`,
    "i"
  ),
  new RegExp(`\\b(?:want|need|(?:would|'d)\\s+like)\\b(?:\\W+(?:to|see|${FILLER}))*\\W+(?:\\w+\\W+){0,3}?${NOUN}\\b`, "i"),
  new RegExp(`\\b${NOUN}\\s+(?:of|with|showing)\\s+\\w+`, "i"),
  new RegExp(`^\\W*(?:\\w+\\W+){1,4}${NOUN}\\W*(?:please)?\\W*$`, "i"),
];

// Questions about working with images, or about the user's own files
const NOT_A_REQUEST =
  /\b((like|love) (your|the|this|these|those)|how|why|what|which|when|code|html|css|javascript|js|react|python|docker|api|sql|tag|function|component|app|website|program|script|upload(ed|ing)?|resize|compress|convert|crop|edit|remove|describe|explain|write|writing|essay|difference|format|document|pdf|file)\b/i;

// "tour options for Delhi with visuals" wants an answer that includes photos,
// so the AI writes it and places the photos itself
const WANTS_ANSWER_TOO = new RegExp(
  `\\b(?:with|including|include|plus|add)\\s+(?:\\w+\\s+){0,3}?${NOUN}\\b`,
  "i"
);

// "images of these" refers to the conversation, which only the AI can follow
const REFERS_BACK =
  /^(?:the |all |each )*(?:it|this|that|these|those|them|above|same|each|all|your|options?|places?)\b/i;

function isImageRequest(message) {
  return (
    HAS_NOUN.test(message) &&
    !WANTS_ANSWER_TOO.test(message) &&
    !NOT_A_REQUEST.test(message) &&
    REQUESTS.some((pattern) => pattern.test(message))
  );
}

// "give me some amazing images of flowers" -> "flowers"
function getSubject(message) {
  const text = message.replace(/[?!.,"]+/g, " ");
  const afterNoun = new RegExp(
    `\\b${NOUN}\\s+(?:of|for|with|showing|about)\\s+(.+)$`,
    "i"
  ).exec(text)?.[1];

  const words = new RegExp(
    `\\b(?:${NOUN}|${FILLER}|give|show|send|share|find|get|search|suggest|bring|download|generate|create|make|draw|want|need|like|see|look|can|could|would|will|you|i|we|to|for|with|and|please|pls|also|now|button)\\b`,
    "gi"
  );

  const subject = afterNoun
    ? afterNoun.replace(/\b(please|pls|for me|with (a )?download.*)\b.*$/i, "")
    : text.replace(words, " ");

  return subject.replace(/\s+/g, " ").trim();
}

function getCount(message) {
  const match = new RegExp(`\\b(\\d{1,2})\\b(?:\\W+\\w+){0,4}?\\W+${NOUN}\\b`, "i").exec(
    message
  );

  return match
    ? Math.min(Math.max(Number(match[1]), 1), MAX_COUNT)
    : DEFAULT_COUNT;
}

// Returns { subject, count }, or null when the message is not asking for
// images. "Show me more images" reuses the subject of an earlier request.
function parseImageRequest(message, history = []) {
  if (!isImageRequest(message)) return null;

  const earlier = history
    .filter((item) => item?.role === "user" && typeof item.content === "string")
    .map((item) => item.content)
    .filter(isImageRequest)
    .reverse();

  const subject = [message, ...earlier].map(getSubject).find(Boolean);

  if (!subject || REFERS_BACK.test(subject)) return null;

  return { subject, count: getCount(message) };
}

// Only sites whose photos are free to use and download. Anything else,
// such as paid Unsplash+ photos or site icons, is dropped.
function toFreePhoto({ url, description }) {
  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const base = `https://${parsed.hostname}${parsed.pathname}`;
  const photo = { alt: description || "" };

  if (parsed.hostname === "images.pexels.com") {
    const id = /^\/photos\/(\d+)\//.exec(parsed.pathname)?.[1];

    return id
      ? {
          ...photo,
          id: `pexels-${id}`,
          thumbnail: `${base}?auto=compress&cs=tinysrgb&w=600`,
          full: `${base}?cs=srgb&fm=jpg&w=2400`,
          site: "Pexels",
          page: `https://www.pexels.com/photo/${id}/`,
        }
      : null;
  }

  if (parsed.hostname === "images.unsplash.com") {
    const id = /^\/photo-([\w-]+)$/.exec(parsed.pathname)?.[1];

    return id
      ? {
          ...photo,
          id: `unsplash-${id}`,
          thumbnail: `${base}?fm=jpg&q=70&w=600`,
          full: `${base}?fm=jpg&q=85&w=2400`,
        }
      : null;
  }

  if (
    parsed.hostname === "cdn.pixabay.com" &&
    /^\/photo\/.+_\d+\.(jpe?g|png|webp)$/i.test(parsed.pathname)
  ) {
    return {
      ...photo,
      id: `pixabay-${parsed.pathname}`,
      thumbnail: base,
      full: base,
      site: "Pixabay",
      page: "https://pixabay.com",
    };
  }

  return null;
}

async function searchImages({ subject, count }) {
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
      query: `${subject} photos`.slice(0, 380),
      search_depth: "basic",
      max_results: 5,
      include_images: true,
      include_image_descriptions: true,
      include_domains: ["pexels.com", "unsplash.com", "pixabay.com"],
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Tavily API error (${response.status})`);
  }

  const data = await response.json();

  // The best matches come first, then photos found on the result pages
  const candidates = [
    ...(data.images || []),
    ...(data.results || []).flatMap((result) => result.images || []),
  ];

  const photos = new Map();

  for (const candidate of candidates) {
    const photo = toFreePhoto(candidate);

    if (photo && !photos.has(photo.id)) photos.set(photo.id, photo);
    if (photos.size === count) break;
  }

  return [...photos.values()].map((photo) => ({
    ...photo,
    alt: (photo.alt || subject).slice(0, 200),
  }));
}

// The AI is only offered photos when the message mentions something visual.
// Left to decide alone, it also added them to ordinary answers.
const VISUAL_WORDS =
  /\b(visual(s|ly)?|images?|photos?|photographs?|pictures?|pics?|snaps?|gallery|illustrations?|illustrated|looks? like|tasveer(en)?)\b/i;

function mentionsVisuals(message) {
  return VISUAL_WORDS.test(message);
}

function removePhotoMarkers(text) {
  return text.replace(/\n*\[\[photo:[^\]\n]*\]\]/gi, "");
}

// Remember recent searches so the same photos do not use up the quota twice
const recentSearches = new Map();
const MAX_RECENT = 200;

async function findAnswerPhotos(subject) {
  const key = subject.toLowerCase();

  if (!recentSearches.has(key)) {
    const photos = await searchImages({ subject, count: 2 });

    if (recentSearches.size >= MAX_RECENT) {
      recentSearches.delete(recentSearches.keys().next().value);
    }

    recentSearches.set(key, photos);
  }

  return recentSearches.get(key);
}

// Tells the AI how to place photos. The frontend swaps each marker for photos.
const PHOTO_INSTRUCTIONS = `
You can show real photos inside your answers.

Use photos when the user asks for visuals, images, photos or pictures together
with an answer (for example "tour options for Delhi with visuals"), or asks for
visuals of something already discussed. Do not use them when the user is only
talking about images, such as asking how to edit or upload one.

To show photos, write a marker on a line of its own, like this:

[[photo: Red Fort Delhi]]

- Still write the complete, useful answer. The photos support it.
- Give each option, place or item its own heading, and put its marker on the
  line directly below that heading, with a blank line before and after.
- Inside the marker write 2 to 5 English words naming one specific, real thing
  that can be photographed, including the city or country for places.
- Use a different subject in every marker, and at most 6 markers.
- Never put markers inside lists, tables or code.
- Photos cannot show charts, diagrams or newly created pictures.
- Never say that you cannot show images, and never write image links.
- You have not seen the photos, so do not describe details in them.
`;

module.exports = {
  PHOTO_INSTRUCTIONS,
  findAnswerPhotos,
  mentionsVisuals,
  parseImageRequest,
  removePhotoMarkers,
  searchImages,
};
