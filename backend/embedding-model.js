const { pipeline } = require("@huggingface/transformers");

function loadEmbeddingModel() {
  return pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
}

module.exports = { loadEmbeddingModel };

// "npm run build" runs this file directly, which saves the model to disk
// so the server does not have to download it each time it starts
if (require.main === module) {
  loadEmbeddingModel()
    .then(() => console.log("Embedding model is ready."))
    .catch((error) => {
      console.error("Embedding model download failed:", error);
      process.exit(1);
    });
}
