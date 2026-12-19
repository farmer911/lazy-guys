import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { TechStackSection } from '@/components/TechStackSection';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { TechStack } from '@/lib/api';
import { usePortfolioStore } from '@/store/usePortfolioStore';

const sampleTechStacks: readonly TechStack[] = [
  { id: '1', name: 'React & TypeScript', category: 'Frontend', proficiency: 95, years_exp: 4 },
  { id: '2', name: 'Tailwind CSS & shadcn/ui', category: 'Frontend', proficiency: 92, years_exp: 3 },
  { id: '3', name: 'Node.js & Express', category: 'Backend', proficiency: 90, years_exp: 4 },
  { id: '4', name: 'PostgreSQL', category: 'Database', proficiency: 85, years_exp: 3.5 },
];

describe('Card slot spacing contract & TechStackSection (Skillset Matrix) UX', () => {
  beforeEach(() => {
    localStorage.clear();
    act(() => {
      usePortfolioStore.setState({ selectedCategory: 'All', locale: 'en' });
    });
  });

  it('gives CardContent symmetric p-5 sm:p-6 padding without sm:pt-0 trap and collapses top padding via data-slot adjacency', () => {
    render(
      <div>
        <Card data-testid="headerless-card">
          <CardContent data-testid="headerless-content">Standalone body</CardContent>
        </Card>
        <Card data-testid="headed-card">
          <CardHeader data-testid="card-header">
            <CardTitle>Heading</CardTitle>
          </CardHeader>
          <CardContent data-testid="headed-content">Headed body</CardContent>
        </Card>
      </div>
    );

    const headerlessContent = screen.getByTestId('headerless-content');
    expect(headerlessContent).toHaveAttribute('data-slot', 'card-content');
    expect(headerlessContent.className).toContain('p-5');
    expect(headerlessContent.className).toContain('sm:p-6');
    expect(headerlessContent.className).not.toContain('sm:pt-0');
    expect(headerlessContent.className).not.toMatch(/(?:^|\s)pt-0(?:\s|$)/);

    const header = screen.getByTestId('card-header');
    const headedContent = screen.getByTestId('headed-content');
    expect(header).toHaveAttribute('data-slot', 'card-header');
    expect(headedContent.className).toContain('[[data-slot=card-header]+&]:pt-0');
  });

  it('renders category counts on every chip, accessible progressbars, active filter count, and omits redundant category badges when filtered', async () => {
    const user = userEvent.setup();
    render(<TechStackSection techStacks={sampleTechStacks} />);

    const card = screen.getByTestId('skillset-matrix-card');
    const chipGroup = within(card).getByRole('group', { name: /filter technologies by category/i });

    const allBtn = within(chipGroup).getByRole('button', { name: /all/i });
    const frontendBtn = within(chipGroup).getByRole('button', { name: /frontend/i });
    const dbBtn = within(chipGroup).getByRole('button', { name: /database/i });

    expect(allBtn).toHaveTextContent('4');
    expect(frontendBtn).toHaveTextContent('2');
    expect(dbBtn).toHaveTextContent('1');
    expect(allBtn.className).toContain('pr-2');

    expect(within(card).getByText(/showing/i)).toBeInTheDocument();

    const progressBars = within(card).getAllByRole('progressbar');
    expect(progressBars).toHaveLength(4);
    expect(progressBars[0]).toHaveAttribute('aria-valuenow', '95');

    // In All view, inline category badges are shown on skill rows
    expect(within(card).getAllByTestId('skill-category-badge')).toHaveLength(4);

    // Filtering to Frontend updates count and hides redundant per-row Frontend badges
    await user.click(frontendBtn);
    expect(frontendBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(card).getAllByRole('progressbar')).toHaveLength(2);
    expect(within(card).queryAllByTestId('skill-category-badge')).toHaveLength(0);
  });
});
