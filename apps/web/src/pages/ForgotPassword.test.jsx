import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import axios from 'axios'
import ForgotPassword from './ForgotPassword'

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

function renderForgot() {
  return render(
    <MemoryRouter>
      <ForgotPassword />
    </MemoryRouter>
  )
}

describe('ForgotPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('показує посилання для локального скидання пароля', async () => {
    const user = userEvent.setup()
    axios.post.mockResolvedValue({
      data: {
        message: 'Якщо акаунт існує, лист надіслано.',
        dev_reset_token: 'reset-token-abc',
        dev_reset_url: 'http://localhost:5173/reset-password?token=reset-token-abc',
      },
    })
    renderForgot()

    await user.type(screen.getByLabelText('Email адреса'), 'user@example.test')
    await user.click(screen.getByRole('button', { name: 'Надіслати інструкції' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Якщо акаунт існує, лист надіслано.')
    expect(screen.getByRole('link', { name: 'Перейти до скидання пароля' })).toHaveAttribute(
      'href',
      '/reset-password?token=reset-token-abc'
    )
    expect(axios.post).toHaveBeenCalledWith('/api/auth/forgot-password', {
      email: 'user@example.test',
    })
  })

  it('показує помилку сервера', async () => {
    const user = userEvent.setup()
    axios.post.mockRejectedValue({
      response: { data: { error: 'Некоректний формат email' } },
    })
    renderForgot()

    await user.type(screen.getByLabelText('Email адреса'), 'bad@example.test')
    await user.click(screen.getByRole('button', { name: 'Надіслати інструкції' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Некоректний формат email')
    expect(screen.getByRole('button', { name: 'Надіслати інструкції' })).toBeEnabled()
  })
})
