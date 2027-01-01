import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AccessReviews, useAccessReviewRegister } from './AccessReviews';

const { session } = vi.hoisted(() => ({ session: { client: { GET: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session, account: { id: 'staff' } }) }));

function Reviews() {
  return <AccessReviews register={useAccessReviewRegister()} />;
}

it.each([true, false])(
  'shows route publishing authority for the current role (superadmin %s)',
  async (superadmin) => {
    session.client.GET.mockImplementation(async (path) =>
      path === '/v1/ops/audit/access-options'
        ? {
            data: {
              data: {
                scope: 'export_payment_summaries',
                currentAccess: superadmin ? 'superadmin' : 'none',
                routePermissions: ['edit_route_drafts', 'publish_routes'].map((scope) => ({
                  scope,
                  currentAccess: 'granted',
                  expiresAt: null,
                  grantId: superadmin ? null : 'grant',
                })),
              },
            },
          }
        : { data: { data: [], page: { nextCursor: null } } },
    );
    render(
      <MemoryRouter>
        <Reviews />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Export payment summaries' });
    for (const scope of ['edit_route_drafts', 'publish_routes']) {
      fireEvent.change(screen.getByLabelText('Staff permission'), { target: { value: scope } });
      if (superadmin) {
        expect(screen.getByText(/Available through your workspace superadmin role/)).toBeVisible();
        expect(screen.queryByRole('button', { name: /Renew access|Request access/ })).toBeNull();
        expect(screen.queryByText(/another staff member/)).toBeNull();
      } else {
        expect(screen.getByRole('button', { name: 'Renew access' })).toBeEnabled();
      }
    }
  },
);
