import React from "react";

interface ContentMetaHeaderProps {
  author?: string;
  creationDate?: string;
  readTime?: number;
}

export function ContentMetaHeader({ author = "Ronnie R Gandhi", creationDate, readTime }: ContentMetaHeaderProps) {
  if (!creationDate && !readTime) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 text-[0.82rem] text-[var(--muted)] bg-[rgba(255,255,255,0.02)] border border-[var(--line)] rounded-full px-4 py-1.5 w-fit mt-3 backdrop-blur-sm shadow-sm transition-all duration-200 hover:border-[var(--accent-2)] hover:bg-[rgba(255,255,255,0.04)]">
      {author && (
        <div className="flex items-center gap-1.5">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-3.5 h-3.5 opacity-75">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
          </svg>
          <span className="font-semibold text-[var(--fg)]">{author}</span>
        </div>
      )}
      
      {creationDate && (
        <>
          <span className="text-[var(--line)] select-none">•</span>
          <div className="flex items-center gap-1.5">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-3.5 h-3.5 opacity-75">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
            </svg>
            <span>{creationDate}</span>
          </div>
        </>
      )}

      {readTime && (
        <>
          <span className="text-[var(--line)] select-none">•</span>
          <div className="flex items-center gap-1.5 text-[var(--accent-2)] font-medium">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-3.5 h-3.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            <span>{readTime} min read</span>
          </div>
        </>
      )}
    </div>
  );
}
