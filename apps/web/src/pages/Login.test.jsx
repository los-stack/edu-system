import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import axios from 'axios'
import toast from 'react-hot-toast'
import Login from './Login'

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
  },
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/dashboard" element={<div>dashboard-page</div>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('Login', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('успішно входить, зберігає користувача й переходить на dashboard', async () => {
    const user = userEvent.setup()
    axios.post.mockResolvedValue({
      data: { user: { id: 7, name: 'Олена', email: 'olena@example.test', role: 'student' } },
    })
    renderLogin()

    await user.type(screen.getByLabelText('Email адреса'), 'olena@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'Secret123!')
    await user.click(screen.getByRole('button', { name: 'Увійти до акаунту' }))

    expect(await screen.findByText('dashboard-page')).toBeInTheDocument()
    expect(axios.post).toHaveBeenCalledWith('/api/auth/login', {
      email: 'olena@example.test',
      password: 'Secret123!',
    })
    expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({
      id: 7,
      role: 'student',
    })
    expect(toast.success).toHaveBeenCalledWith('Успішний вхід!')
  })

  it('показує помилку API та не зберігає сесію', async () => {
    const user = userEvent.setup()
    axios.post.mockRejectedValue({
      response: { data: { error: 'Невірний email або пароль' } },
    })
    renderLogin()

    await user.type(screen.getByLabelText('Email адреса'), 'wrong@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'Wrong123')
    await user.click(screen.getByRole('button', { name: 'Увійти до акаунту' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Невірний email або пароль')
    expect(localStorage.getItem('user')).toBeNull()
    expect(toast.error).toHaveBeenCalledWith('Помилка входу')
    expect(screen.queryByText('dashboard-page')).not.toBeInTheDocument()
  })

  it('використовує загальне повідомлення, якщо сервер недоступний', async () => {
    const user = userEvent.setup()
    axios.post.mockRejectedValue(new Error('Network Error'))
    renderLogin()

    await user.type(screen.getByLabelText('Email адреса'), 'offline@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'Offline123')
    await user.click(screen.getByRole('button', { name: 'Увійти до акаунту' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Помилка підключення до сервера')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Увійти до акаунту' })).toBeEnabled()
    })
  })
})
