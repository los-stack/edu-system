import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import axios from 'axios'
import toast from 'react-hot-toast'
import ResetPassword from './ResetPassword'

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

function renderReset(initialPath = '/reset-password?token=reset-token-123') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ResetPassword />
    </MemoryRouter>
  )
}

describe('ResetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('показує попередження, якщо в посиланні немає токена', () => {
    renderReset('/reset-password')
    expect(screen.getByRole('alert')).toHaveTextContent('відсутній токен')
    expect(screen.queryByRole('button', { name: 'Змінити пароль' })).not.toBeInTheDocument()
  })

  it('не відправляє форму, якщо паролі не співпадають', async () => {
    const user = userEvent.setup()
    renderReset()

    await user.type(screen.getByLabelText('Новий пароль', { selector: 'input' }), 'NewPass123')
    await user.type(screen.getByLabelText('Підтвердіть пароль'), 'OtherPass123')
    await user.click(screen.getByRole('button', { name: 'Змінити пароль' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Паролі не співпадають.')
    expect(axios.post).not.toHaveBeenCalled()
  })

  it('перевіряє політику пароля на клієнті', async () => {
    const user = userEvent.setup()
    renderReset()

    await user.type(screen.getByLabelText('Новий пароль', { selector: 'input' }), 'abcdef')
    await user.type(screen.getByLabelText('Підтвердіть пароль'), 'abcdef')
    // Нативна HTML-валідація (pattern) блокує кнопку, тому перевіряємо
    // дублюючу перевірку в обробнику submit напряму.
    fireEvent.submit(screen.getByRole('button', { name: 'Змінити пароль' }).closest('form'))

    expect(screen.getByRole('alert')).toHaveTextContent('Пароль має містити від 6 до 128 символів і хоча б одну цифру.')
    expect(axios.post).not.toHaveBeenCalled()
  })

  it('успішно змінює пароль і показує підтвердження', async () => {
    const user = userEvent.setup()
    axios.post.mockResolvedValue({ data: { message: 'Пароль успішно змінено!' } })
    renderReset()

    await user.type(screen.getByLabelText('Новий пароль', { selector: 'input' }), 'NewPass123')
    await user.type(screen.getByLabelText('Підтвердіть пароль'), 'NewPass123')
    await user.click(screen.getByRole('button', { name: 'Змінити пароль' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Пароль успішно змінено!')
    expect(axios.post).toHaveBeenCalledWith('/api/auth/reset-password', {
      token: 'reset-token-123',
      newPassword: 'NewPass123',
    })
    expect(toast.success).toHaveBeenCalledWith('Пароль успішно змінено!')
  })

  it('показує помилку API про недійсний токен', async () => {
    const user = userEvent.setup()
    axios.post.mockRejectedValue({
      response: { data: { error: 'Посилання для скидання пароля недійсне або термін його дії минув.' } },
    })
    renderReset()

    await user.type(screen.getByLabelText('Новий пароль', { selector: 'input' }), 'NewPass123')
    await user.type(screen.getByLabelText('Підтвердіть пароль'), 'NewPass123')
    await user.click(screen.getByRole('button', { name: 'Змінити пароль' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Посилання для скидання пароля недійсне')
    expect(toast.error).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Змінити пароль' })).toBeEnabled()
  })
})
