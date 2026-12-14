import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DetailSheet, DetailSheetLabel } from './detail-sheet';

function Sheet() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <DetailSheet title="Feeding plan" badge={<span>New</span>} onClose={() => setOpen(false)}>
      <DetailSheetLabel>Today</DetailSheetLabel>
      <p>Body</p>
    </DetailSheet>
  );
}

describe('DetailSheet', () => {
  it('is a dialog named by its title, with the badge beside it', () => {
    render(<Sheet />);
    const dialog = screen.getByRole('dialog', { name: 'Feeding plan' });
    expect(dialog).toHaveTextContent('New');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Body');
  });

  it('starts on the close button and closes from it', async () => {
    render(<Sheet />);
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    await userEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Escape', async () => {
    render(<Sheet />);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
