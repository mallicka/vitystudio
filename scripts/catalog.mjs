import { DatabaseSync } from "node:sqlite";
import { readFileSync, copyFileSync } from "node:fs";
const db = new DatabaseSync("src-tauri/resources/catalog.db");
db.exec(
  "DROP TABLE IF EXISTS props; CREATE VIRTUAL TABLE props USING fts5(name,paths UNINDEXED); BEGIN",
);
const put = db.prepare("INSERT INTO props(name,paths) VALUES(?,?)");
const all = JSON.parse(
  readFileSync("node_modules/@tabler/icons/tabler-nodes-outline.json"),
);
const featured =
  "rocket bulb world telescope satellite moon stars planet sun cloud bolt comet compass mountain trees flower sailboat bike plane map pin home building bank briefcase chart-bar presentation analytics target flag note book pencil school microscope atom camera device-mobile headphones heart user friends cat dog coffee clock".split(
    " ",
  );
for (const name of new Set([...featured, ...Object.keys(all)]))
  if (all[name])
    put.run(
      name.replaceAll("-", " "),
      JSON.stringify(all[name].map((a) => a[1].d)),
    );
db.exec("COMMIT; VACUUM");
copyFileSync(
  "node_modules/@tabler/icons/LICENSE",
  "src-tauri/resources/Tabler-LICENSE.txt",
);
