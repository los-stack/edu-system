import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ProtectedRoute from './ProtectedRoute'

function renderProtected({ path = '/protected', requiredRole, user } = {}) {
  if (user !== undefined) {
    localStorage.setItem('user', typeof user === 'string' ? user : JSON.stringify(user))
  }

  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<div>login-page</div>} />
        <Route path="/dashboard" element={<div>dashboard-page</div>} />
        <Route
          path="/protected"
          element={(
            <ProtectedRoute requiredRole={requiredRole}>
              <div>secret-content</div>
            </ProtectedRoute>
          )}
        />
      </Routes>
    </MemoryRouter>
  )
}

describe('ProtectedRoute', () => {
  it('перенаправляє неавторизованого користувача на сторінку входу', () => {
    renderProtected()
    expect(screen.getByText('login-page')).toBeInTheDocument()
    expect(screen.queryByText('secret-content')).not.toBeInTheDocument()
  })

  it('перенаправляє на вхід, якщо localStorage містить некоректний JSON', () => {
    renderProtected({ user: '{broken-json' })
    expect(screen.getByText('login-page')).toBeInTheDocument()
  })

  it('показує захищений вміст авторизованому користувачу без обмеження ролі', () => {
    renderProtected({ user: { id: 1, role: 'student', name: 'Студент' } })
    expect(screen.getByText('secret-content')).toBeInTheDocument()
  })

  it('перенаправляє користувача з іншою роллю на dashboard', () => {
    renderProtected({
      requiredRole: 'admin',
      user: { id: 2, role: 'student', name: 'Студент' },
    })
    expect(screen.getByText('dashboard-page')).toBeInTheDocument()
    expect(screen.queryByText('secret-content')).not.toBeInTheDocument()
  })

  it('дозволяє доступ користувачу з потрібною роллю', () => {
    renderProtected({
      requiredRole: 'admin',
      user: { id: 3, role: 'admin', name: 'Адміністратор' },
    })
    expect(screen.getByText('secret-content')).toBeInTheDocument()
  })
})
