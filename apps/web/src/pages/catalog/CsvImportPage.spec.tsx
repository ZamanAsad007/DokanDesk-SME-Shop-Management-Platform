import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CsvImportPage } from './CsvImportPage';
import { catalogApi } from '@/lib/endpoints';

describe('CsvImportPage', () => {
  it('submits CSV content and displays validation report', async () => {
    const user = userEvent.setup();
    const importSpy = vi.spyOn(catalogApi, 'importCsv').mockResolvedValue({
      totalRows: 2,
      importedCount: 1,
      failedCount: 1,
      errors: [{ row: 3, sku: 'BAD-1', message: 'Unit code is required' }],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <CsvImportPage />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('cell', { name: 'Basmati Rice 5kg' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run import/i }));

    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Imported: 1/i)).toBeInTheDocument();
      expect(screen.getByText(/Failed: 1/i)).toBeInTheDocument();
      expect(screen.getByText(/Unit code is required/i)).toBeInTheDocument();
    });
  });
});
