import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import axios from 'axios'
import toast from 'react-hot-toast'
import Register from './Register'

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

function renderRegister() {
  return render(
    <MemoryRouter>
      <Register />
    </MemoryRouter>
  )
}

describe('Register', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('валідує пароль на клієнті до запиту до API', async () => {
    const user = userEvent.setup()
    renderRegister()

    await user.type(screen.getByLabelText("Повне ім'я"), 'Тестовий Користувач')
    await user.type(screen.getByLabelText('Email адреса'), 'new@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'abcdef')
    // Нативна HTML-валідація (pattern) блокує кнопку, тому перевіряємо
    // дублюючу перевірку в обробнику submit напряму.
    fireEvent.submit(screen.getByRole('button', { name: 'Створити акаунт' }).closest('form'))

    expect(screen.getByRole('alert')).toHaveTextContent('Пароль має містити від 6 до 128 символів і хоча б одну цифру.')
    expect(axios.post).not.toHaveBeenCalled()
  })

  it('надсилає роль teacher та показує екран підтвердження пошти', async () => {
    const user = userEvent.setup()
    axios.post.mockResolvedValue({
      data: { email_verification: { sent: false, dev_token: 'verify-token-123' } },
    })
    renderRegister()

    await user.type(screen.getByLabelText("Повне ім'я"), 'Нова Викладачка')
    await user.type(screen.getByLabelText('Email адреса'), 'teacher@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'Strong123')
    await user.selectOptions(screen.getByLabelText('Я реєструюся як'), 'teacher')
    await user.click(screen.getByRole('button', { name: 'Створити акаунт' }))

    expect(await screen.findByRole('heading', { name: 'Перевірте пошту' })).toBeInTheDocument()
    expect(screen.getByText('teacher@example.test')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Підтвердити email за посиланням' })).toHaveAttribute(
      'href',
      '/verify-email?token=verify-token-123'
    )
    expect(axios.post).toHaveBeenCalledWith('/api/auth/register', {
      name: 'Нова Викладачка',
      email: 'teacher@example.test',
      password: 'Strong123',
      role: 'teacher',
    })
    expect(toast.success).toHaveBeenCalledWith('Реєстрація успішна!')
  })

  it('показує помилку реєстрації з відповіді API', async () => {
    const user = userEvent.setup()
    axios.post.mockRejectedValue({
      response: { data: { error: 'Користувач з таким email вже існує' } },
    })
    renderRegister()

    await user.type(screen.getByLabelText("Повне ім'я"), 'Існуючий Користувач')
    await user.type(screen.getByLabelText('Email адреса'), 'existing@example.test')
    await user.type(screen.getByLabelText('Пароль'), 'Strong123')
    await user.click(screen.getByRole('button', { name: 'Створити акаунт' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Користувач з таким email вже існує')
    expect(toast.error).toHaveBeenCalledWith('Помилка реєстрації')
    expect(screen.getByRole('button', { name: 'Створити акаунт' })).toBeEnabled()
  })
})
