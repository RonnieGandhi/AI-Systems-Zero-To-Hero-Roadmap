import React from 'react';
import Script from 'next/script';

type StructuredDataProps = {
  data: Record<string, any>;
};

export function StructuredData({ data }: StructuredDataProps) {
  return (
    <Script
      id="structured-data-ld-json"
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
