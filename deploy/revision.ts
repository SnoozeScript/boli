/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

// The Docker context does not include .git. Fingerprint the same inputs in CI and Docker.
const hash = new Bun.CryptoHasher("sha256");
const paths = [
  "Dockerfile",
  "package.json",
  "bun.lock",
  "index.html",
  "tsconfig.json",
  "vite.config.ts",
  "deploy/notices.ts",
  ...new Bun.Glob("src/**/*").scanSync({ onlyFiles: true }),
  ...new Bun.Glob("db/migrations/**/*").scanSync({ onlyFiles: true }),
];
for (const path of paths.sort()) {
  hash.update(path);
  hash.update(await Bun.file(path).arrayBuffer());
}
console.log(hash.digest("hex").slice(0, 16));

export {};
