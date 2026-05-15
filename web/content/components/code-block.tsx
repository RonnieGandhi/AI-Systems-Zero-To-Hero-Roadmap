type Props = {
  language?: string;
  code: string;
};

export function CodeBlock({ language, code }: Props) {
  return (
    <pre className="code-block">
      {language ? <div className="code-block-lang">{language}</div> : null}
      <code>{code}</code>
    </pre>
  );
}