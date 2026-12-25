// The Docker context does not include .git. Fingerprint the same inputs in CI and Docker.
const hash = new Bun.CryptoHasher("sha256");
const paths = [
  "Dockerfile",
  "package.json",
  "bun.lock",
  "index.html",
  "tsconfig.json",
  "vite.config.ts",
  ...new Bun.Glob("src/**/*").scanSync({ onlyFiles: true }),
  ...new Bun.Glob("db/migrations/**/*").scanSync({ onlyFiles: true }),
];
for (const path of paths.sort()) {
  hash.update(path);
  hash.update(await Bun.file(path).arrayBuffer());
}
console.log(hash.digest("hex").slice(0, 16));

export {};
