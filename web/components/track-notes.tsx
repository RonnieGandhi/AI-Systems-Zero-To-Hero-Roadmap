import { ArticleMarkdown } from "@/components/article/markdown";

const QUIZ = /^## Check your understanding\n([\s\S]*?)(?=^## |$(?![\s\S]))/m;
const QUESTION = /^\d+\. \*\*(.+?)\*\* (.+)$/gm;

/** The notes as written, with each self-check answer held back until the reader opens it. */
export function TrackNotes({ source }: { source: string }) {
  const quiz = QUIZ.exec(source);
  const questions = [...(quiz?.[1].matchAll(QUESTION) ?? [])];
  if (!quiz || !questions.length) return <ArticleMarkdown>{source}</ArticleMarkdown>;
  return (
    <>
      <ArticleMarkdown>{source.slice(0, quiz.index)}</ArticleMarkdown>
      <div className="article-md">
        <h2>Check your understanding</h2>
        {questions.map(([, question, answer], i) => (
          <details key={i} className="depth-item quiz-item">
            <summary>
              <span className="depth-title">{question.replace(/`/g, "")}</span>
              <span className="depth-toggle-hint" aria-hidden="true" />
            </summary>
            <div className="prose-section-body">
              <ArticleMarkdown>{answer}</ArticleMarkdown>
            </div>
          </details>
        ))}
      </div>
      <ArticleMarkdown>{source.slice(quiz.index + quiz[0].length)}</ArticleMarkdown>
    </>
  );
}
