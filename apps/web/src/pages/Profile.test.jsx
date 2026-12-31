import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import Profile from './Profile';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const baseUser = {
  id: 5,
  name: 'Олена Коваль',
  email: 'olena@example.test',
  role: 'student',
  avatar_url: null,
  email_verified: true,
};

function renderProfile() {
  localStorage.setItem('user', JSON.stringify(baseUser));
  return render(
    <MemoryRouter initialEntries={['/profile']}>
      <Routes>
        <Route path="/profile" element={<Profile />} />
        <Route path="/" element={<div>login-page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Profile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockResolvedValue({ data: baseUser });
  });

  it('завантажує профіль і оновлює ім’я та email через API', async () => {
    const user = userEvent.setup();
    axios.put.mockResolvedValue({
      data: {
        user: { ...baseUser, name: 'Олена Нове', email: 'new@example.test' },
        email_verification: { sent: false, dev_url: '/verify-email?token=abc' },
      },
    });
    renderProfile();

    const nameInput = await screen.findByLabelText("Повне ім'я");
    expect(nameInput).toHaveValue('Олена Коваль');
    expect(screen.getByLabelText('Email адреса')).toHaveValue('olena@example.test');
    expect(axios.get).toHaveBeenCalledWith('/api/users/profile');

    await user.clear(nameInput);
    await user.type(nameInput, 'Олена Нове');
    const emailInput = screen.getByLabelText('Email адреса');
    await user.clear(emailInput);
    await user.type(emailInput, 'new@example.test');
    await user.click(screen.getByRole('button', { name: 'Зберегти зміни' }));

    expect(axios.put).toHaveBeenCalledWith('/api/users/profile', {
      name: 'Олена Нове',
      email: 'new@example.test',
    });
    expect(toast.success).toHaveBeenCalledWith('Особисті дані успішно оновлено!');
    expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({
      name: 'Олена Нове',
      email: 'new@example.test',
    });
  });

  it('показує помилку API при оновленні профілю', async () => {
    const user = userEvent.setup();
    axios.put.mockRejectedValue({
      response: { data: { error: 'Користувач з таким email вже існує' } },
    });
    renderProfile();

    const emailInput = await screen.findByLabelText('Email адреса');
    await user.clear(emailInput);
    await user.type(emailInput, 'existing@example.test');
    await user.click(screen.getByRole('button', { name: 'Зберегти зміни' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Користувач з таким email вже існує');
    expect(toast.error).toHaveBeenCalledWith('Користувач з таким email вже існує');
    expect(JSON.parse(localStorage.getItem('user')).email).toBe('olena@example.test');
  });

  it('не змінює пароль, якщо нові паролі не співпадають', async () => {
    const user = userEvent.setup();
    renderProfile();

    await screen.findByLabelText('Поточний пароль');
    await user.type(screen.getByLabelText('Поточний пароль'), 'OldPass123');
    await user.type(screen.getByLabelText('Новий пароль'), 'NewPass123');
    await user.type(screen.getByLabelText('Підтвердіть новий пароль'), 'OtherPass123');
    await user.click(screen.getByRole('button', { name: 'Оновити пароль' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Нові паролі не співпадають');
    expect(axios.put).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Нові паролі не співпадають');
  });

  it('після успішної зміни пароля очищає сесію та веде на вхід', async () => {
    const user = userEvent.setup();
    axios.put.mockResolvedValue({ data: { message: 'Пароль оновлено' } });
    renderProfile();

    await screen.findByLabelText('Поточний пароль');
    await user.type(screen.getByLabelText('Поточний пароль'), 'OldPass123');
    await user.type(screen.getByLabelText('Новий пароль'), 'NewPass123');
    await user.type(screen.getByLabelText('Підтвердіть новий пароль'), 'NewPass123');
    await user.click(screen.getByRole('button', { name: 'Оновити пароль' }));

    expect(await screen.findByText('login-page')).toBeInTheDocument();
    expect(axios.put).toHaveBeenCalledWith('/api/users/password', {
      currentPassword: 'OldPass123',
      newPassword: 'NewPass123',
    });
    expect(localStorage.getItem('user')).toBeNull();
  });
});
