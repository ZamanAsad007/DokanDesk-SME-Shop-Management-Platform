import { useMemo } from 'react';
import { generateQrMatrix, generateQrSvg } from '@dokandesk/shared';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  filename?: string;
  showDownload?: boolean;
}

export function QrCodeSvg({
  value,
  size = 180,
  filename = 'shop-catalog-qr.svg',
  showDownload = true,
}: QrCodeSvgProps) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  const margin = 4;
  const viewSize = matrix.length + margin * 2;

  const handleDownload = () => {
    const svgString = generateQrSvg(value, { size: 400, margin: 4 });
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div className="rounded-lg border bg-white p-2 shadow-sm">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          width={size}
          height={size}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`QR code for ${value}`}
        >
          <rect width={viewSize} height={viewSize} fill="#ffffff" />
          <g fill="#000000">
            {matrix.map((row, r) =>
              row.map((dark, c) =>
                dark ? <rect key={`${r}-${c}`} x={c + margin} y={r + margin} width={1} height={1} /> : null,
              ),
            )}
          </g>
        </svg>
      </div>
      {showDownload ? (
        <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
          <Download className="h-3.5 w-3.5" />
          Download QR
        </Button>
      ) : null}
    </div>
  );
}
