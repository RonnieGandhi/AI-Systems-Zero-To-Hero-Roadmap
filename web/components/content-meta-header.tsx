import React from "react";

const AUTHOR_LINKEDIN = "https://www.linkedin.com/in/ronniergandhi/";

function LinkedInIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.062 2.062 0 0 1 2.063-2.063 2.062 2.062 0 0 1 2.063 2.063 2.062 2.062 0 0 1-2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
}

interface ContentMetaHeaderProps {
  author?: string;
  creationDate?: string;
  readTime?: number;
  authorLinkedIn?: string;
}

export function ContentMetaHeader({
  author = "Ronnie R Gandhi",
  creationDate,
  readTime,
  authorLinkedIn = AUTHOR_LINKEDIN,
}: ContentMetaHeaderProps) {
  if (!creationDate && !readTime && !author) return null;

  return (
    <a
      href={authorLinkedIn}
      target="_blank"
      rel="noopener noreferrer"
      className="content-meta-header group"
      aria-label={`${author}${creationDate ? ` · ${creationDate}` : ""}${readTime ? ` · ${readTime} min read` : ""} — view LinkedIn profile`}
    >
      {author && (
        <span className="content-meta-header-segment content-meta-header-author">
          <LinkedInIcon className="content-meta-header-icon shrink-0" />
          <span>{author}</span>
        </span>
      )}

      {creationDate && (
        <>
          <span className="content-meta-header-dot" aria-hidden="true">
            •
          </span>
          <span className="content-meta-header-segment">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
              className="content-meta-header-icon"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
              />
            </svg>
            <span>{creationDate}</span>
          </span>
        </>
      )}

      {readTime && (
        <>
          <span className="content-meta-header-dot" aria-hidden="true">
            •
          </span>
          <span className="content-meta-header-segment content-meta-header-read">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
              className="content-meta-header-icon"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
              />
            </svg>
            <span>{readTime} min read</span>
          </span>
        </>
      )}
    </a>
  );
}
