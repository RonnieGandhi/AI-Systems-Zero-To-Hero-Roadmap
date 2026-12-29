import { content } from "./content";
import { interview } from "./interview";
import { curriculum } from "./curriculum";

content.versions = {
  interview,
  "deep-dive": { sections: content.sections, quickCard: content.quickCard },
};
content.curriculum = curriculum;

export { content };
