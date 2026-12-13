import React, { useEffect, useMemo, useState } from 'react';
import { createRendererLogger } from '../../lib/logger';
const log = createRendererLogger('CodeBlock');

interface CodeBlockProps {
    code: string;
    language?: string;
    showLineNumbers?: boolean;
    wrapLongLines?: boolean;
    className?: string;
    lineBackground?: (lineNumber: number) => string | undefined;
}

type HighlightLine = (code: string, language?: string) => string;

let highlighterPromise: Promise<HighlightLine> | null = null;

function loadHighlighter(): Promise<HighlightLine> {
    highlighterPromise ??= import('../../lib/syntaxHighlighter')
        .then(({ highlightCodeLine }) => highlightCodeLine);
    return highlighterPromise;
}

function escapeHtml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
    code,
    language,
    showLineNumbers = false,
    wrapLongLines = false,
    className = '',
    lineBackground,
}) => {
    const sourceLines = useMemo(() => code.replaceAll('\r\n', '\n').split('\n'), [code]);
    const [highlightedLines, setHighlightedLines] = useState<string[]>(() => sourceLines.map(escapeHtml));

    useEffect(() => {
        let cancelled = false;
        setHighlightedLines(sourceLines.map(escapeHtml));
        loadHighlighter().then((highlightLine) => {
            if (!cancelled) {
                setHighlightedLines(sourceLines.map((line) => highlightLine(line, language)));
            }
        }).catch((error) => {
            log.error('Syntax highlighting failed:', error);
        });
        return () => {
            cancelled = true;
        };
    }, [language, sourceLines]);

    return (
        <pre
            className={`ghost-code-block ${wrapLongLines ? 'ghost-code-block--wrap' : ''} ${className}`.trim()}
        >
            <code>
                {highlightedLines.map((highlightedLine, index) => {
                    const lineNumber = index + 1;
                    return (
                        <span
                            key={`${lineNumber}-${sourceLines[index]}`}
                            className="ghost-code-line"
                            style={{ backgroundColor: lineBackground?.(lineNumber) }}
                        >
                            {showLineNumbers && (
                                <span className="ghost-code-line-number" aria-hidden="true">
                                    {lineNumber}
                                </span>
                            )}
                            <span
                                className="ghost-code-line-content"
                                dangerouslySetInnerHTML={{ __html: highlightedLine || ' ' }}
                            />
                        </span>
                    );
                })}
            </code>
        </pre>
    );
};
