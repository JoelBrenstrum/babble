import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DetailSheet, DetailSheetLabel } from './detail-sheet';

describe('DetailSheet', () => {
  it('is a dialog named by its title, with the badge beside it', () => {
    render(
      <DetailSheet title="Feeding plan" badge={<span>New</span>} onClose={vi.fn()}>
        <DetailSheetLabel>Today</DetailSheetLabel>
        <p>Body</p>
      </DetailSheet>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Feeding plan' });
    expect(dialog).toHaveTextContent('New');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Body');
  });

  it('starts on the close button and closes from it or with Escape', async () => {
    const onClose = vi.fn();
    render(
      <DetailSheet title="Feeding plan" onClose={onClose}>
        <p>Body</p>
      </DetailSheet>,
    );
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    await userEvent.click(close);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
