import jsPDF from 'jspdf';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('pdfGenerator');

interface Meeting {
    id: string;
    title: string;
    date: string;
    duration: string;
    summary: string;
    detailedSummary?: {
        actionItems: string[];
        keyPoints: string[];
    };
    transcript?: Array<{
        speaker: string;
        text: string;
        timestamp: number;
    }>;
    usage?: Array<{
        type: 'assist' | 'followup' | 'chat' | 'followup_questions';
        timestamp: number;
        question?: string;
        answer?: string;
        items?: string[];
    }>;
    screenshots?: string[];
}

export const generateMeetingPDF = async (meeting: Meeting) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 20;
    const contentWidth = pageWidth - (margin * 2);
    let y = 20;

    const sanitizePdfText = (value: string): string => {
        return Array.from(String(value || ''))
            .filter((character) => {
                const codePoint = character.codePointAt(0) || 0;
                return codePoint >= 32 && codePoint !== 127;
            })
            .join('')
            .replace(/[–—]/g, '-')
            .replace(/[“”]/g, '"')
            .replace(/[‘’]/g, "'")
            .replace(/\u00e2\u20ac\u00a2/g, '-');
    };

    // Helper for adding text with auto-page break
    const addText = (text: string, fontSize: number = 10, isBold: boolean = false, color: string = '#000000') => {
        doc.setFontSize(fontSize);
        doc.setFont('helvetica', isBold ? 'bold' : 'normal');
        doc.setTextColor(color);

        const lines = doc.splitTextToSize(sanitizePdfText(text), contentWidth);

        // Check if we need a new page
        if (y + (lines.length * fontSize * 0.5) > pageHeight - margin) {
            doc.addPage();
            y = 20;
        }

        doc.text(lines, margin, y);
        y += (lines.length * fontSize * 0.5) + 2; // Add some spacing
    };

    const addVerticalSpace = (amount: number) => {
        y += amount;
    };

    const addPageIfNeeded = (heightNeeded: number) => {
        if (y + heightNeeded > pageHeight - margin) {
            doc.addPage();
            y = 20;
        }
    };

    // --- Header ---
    addText(meeting.title, 18, true, '#000000');
    addVerticalSpace(2);
    addText(`${meeting.date} • ${meeting.duration}`, 10, false, '#666666');
    addVerticalSpace(10);

    // --- Summary ---
    if (meeting.summary) {
        addText('Summary', 14, true, '#000000');
        addVerticalSpace(2);
        addText(meeting.summary, 10, false, '#333333');
        addVerticalSpace(8);
    }

    if (meeting.detailedSummary) {
        if (meeting.detailedSummary.actionItems && meeting.detailedSummary.actionItems.length > 0) {
            addText('Action Items', 12, true, '#000000');
            meeting.detailedSummary.actionItems.forEach(item => {
                addText(`• ${item}`, 10, false, '#333333');
            });
            addVerticalSpace(5);
        }

        if (meeting.detailedSummary.keyPoints && meeting.detailedSummary.keyPoints.length > 0) {
            addText('Key Points', 12, true, '#000000');
            meeting.detailedSummary.keyPoints.forEach(point => {
                addText(`• ${point}`, 10, false, '#333333');
            });
            addVerticalSpace(8);
        }
    }

    // --- Transcript ---
    if (meeting.transcript && meeting.transcript.length > 0) {
        addText('Transcript', 14, true, '#000000');
        addVerticalSpace(2);

        meeting.transcript.forEach(entry => {
            const timeStr = new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            // Speaker line
            addText(`${entry.speaker} [${timeStr}]`, 10, true, '#444444');
            // Text line
            addText(entry.text, 10, false, '#333333');
            addVerticalSpace(2);
        });
        addVerticalSpace(8);
    }

    // --- Usage (Q&A / AI Interactions) ---
    if (meeting.usage && meeting.usage.length > 0) {
        addText('AI Usage & Interactions', 14, true, '#000000');
        addVerticalSpace(2);

        meeting.usage.forEach(item => {
            if (item.type === 'chat' && item.question && item.answer) {
                addText(`Q: ${item.question}`, 10, true, '#222222');
                addText(`A: ${item.answer}`, 10, false, '#444444');
                addVerticalSpace(3);
            }
            else if (item.type === 'assist' && item.answer) {
                addText('Assist:', 10, true, '#222222');
                addText(item.answer, 10, false, '#444444');
                addVerticalSpace(3);
            }
        });
    }

    // --- Screenshots ---
    if (meeting.screenshots && meeting.screenshots.length > 0) {
        addVerticalSpace(8);
        addText('Screenshots', 14, true, '#000000');
        addVerticalSpace(2);

        for (let i = 0; i < meeting.screenshots.length; i++) {
            const screenshotPath = meeting.screenshots[i];
            try {
                const preview = await window.electronAPI?.getImagePreview?.(screenshotPath);
                if (!preview) {
                    addText(`Screenshot ${i + 1}: preview unavailable`, 9, false, '#666666');
                    continue;
                }

                const imageProps = doc.getImageProperties(preview);
                const imageFormat = preview.startsWith('data:image/jpeg') || preview.startsWith('data:image/jpg')
                    ? 'JPEG'
                    : 'PNG';
                const imageWidth = contentWidth;
                const imageHeight = Math.min(
                    (imageProps.height * imageWidth) / imageProps.width,
                    pageHeight - (margin * 2) - 12
                );

                addPageIfNeeded(imageHeight + 14);
                addText(`Screenshot ${i + 1}`, 10, true, '#444444');
                doc.addImage(preview, imageFormat, margin, y, imageWidth, imageHeight, undefined, 'FAST');
                y += imageHeight + 6;
            } catch (error) {
                log.error('Failed to add screenshot to PDF:', error);
                addText(`Screenshot ${i + 1}: export failed`, 9, false, '#666666');
            }
        }
    }

    // Save
    const safeTitle = meeting.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();

    // --- Viral Growth Footer ---
    addVerticalSpace(20);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor('#888888');
    const footerText = "Transcribed and summarized instantly by Ghost Writer. Get it here.";
    const footerWidth = doc.getTextWidth(footerText);
    const centerX = (pageWidth - footerWidth) / 2;
    doc.text(footerText, centerX, pageHeight - 15);

    doc.save(`${safeTitle}.pdf`);
};
