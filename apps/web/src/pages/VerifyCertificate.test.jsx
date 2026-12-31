import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import axios from 'axios';
import VerifyCertificate from './VerifyCertificate';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

function renderPage(initialPath = '/verify-certificate') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/verify-certificate" element={<VerifyCertificate />} />
        <Route path="/verify-certificate/:code" element={<VerifyCertificate />} />
        <Route path="/catalog" element={<div>catalog-page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('VerifyCertificate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('показує підказку, коли код ще не введено', () => {
    renderPage();
    expect(screen.getByText(/Введіть код сертифіката ліворуч/)).toBeInTheDocument();
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('перевіряє код з URL і показує дійсний сертифікат', async () => {
    axios.get.mockResolvedValue({
      data: {
        valid: true,
        certificate: {
          code: 'EP-2026-ABC12345',
          student_name: 'Марія Іваненко',
          course_title: 'Основи веброзробки',
          issued_at: '2026-12-20T10:00:00.000Z',
          status: 'active',
        },
      },
    });

    renderPage('/verify-certificate/EP-2026-ABC12345');

    expect(await screen.findByText('Сертифікат дійсний')).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledWith('/api/public/certificates/EP-2026-ABC12345');
    expect(screen.getByText('Марія Іваненко')).toBeInTheDocument();
    expect(screen.getByText('Основи веброзробки')).toBeInTheDocument();
    expect(screen.getByText('EP-2026-ABC12345')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('показує статус анульованого сертифіката', async () => {
    axios.get.mockResolvedValue({
      data: {
        valid: false,
        certificate: {
          code: 'EP-2026-REVOKED1',
          student_name: 'Іван Петренко',
          course_title: 'Алгоритми',
          issued_at: '2026-11-01T09:00:00.000Z',
          status: 'revoked',
          revoked_at: '2026-12-01T09:00:00.000Z',
        },
      },
    });

    renderPage('/verify-certificate/EP-2026-REVOKED1');

    expect(await screen.findByText('Сертифікат анульовано')).toBeInTheDocument();
    expect(screen.getByText(/Цей сертифікат було анульовано/)).toBeInTheDocument();
  });

  it('показує помилку API, якщо сертифікат не знайдено', async () => {
    axios.get.mockRejectedValue({
      response: { data: { error: 'Сертифікат не знайдено.' } },
    });

    renderPage('/verify-certificate/EP-2026-MISSING');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Сертифікат не знайдено');
    expect(screen.getByText('Сертифікат не знайдено.')).toBeInTheDocument();
  });

  it('переходить до перевірки за кодом із форми', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({
      data: {
        valid: true,
        certificate: {
          code: 'EP-2026-FORMCODE',
          student_name: 'Олена Коваль',
          course_title: 'Бази даних',
          issued_at: '2026-12-25T10:00:00.000Z',
          status: 'active',
        },
      },
    });

    renderPage();
    await user.type(screen.getByLabelText('Код сертифіката'), '  EP-2026-FORMCODE  ');
    await user.click(screen.getByRole('button', { name: 'Перевірити' }));

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledWith('/api/public/certificates/EP-2026-FORMCODE');
    });
    expect(await screen.findByText('Сертифікат дійсний')).toBeInTheDocument();
  });
});
