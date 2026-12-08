import { NextResponse } from 'next/server'
// The client you created from the Server-Side Auth instructions
import { createClient } from '../../../../utils/supabase/server'

export async function GET(request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const isRecovery = searchParams.get('redirect_to') === '/protected/reset-password'
  const requestedPath = searchParams.get('next') ?? '/'
  const isLocalPath = requestedPath.startsWith('/') && !requestedPath.startsWith('//') && !requestedPath.includes('\\')
  const next = isRecovery ? '/reset-password' : (isLocalPath ? requestedPath : '/')

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const forwardedHost = request.headers.get('x-forwarded-host') // original origin before load balancer
      const isLocalEnv = process.env.NODE_ENV === 'development'
      if (isLocalEnv) {
        // we can be sure that there is no load balancer in between, so no need to watch for X-Forwarded-Host
        return NextResponse.redirect(`${origin}${next}`)
      } else if (forwardedHost) {
        return NextResponse.redirect(`https://${forwardedHost}${next}`)
      } else {
        return NextResponse.redirect(`${origin}${next}`)
      }
    }
  }

  const fallback = new URL(isRecovery ? '/forgot-password' : '/sign-in', origin)
  fallback.searchParams.set('error', isRecovery
    ? 'Request a new password reset link and open it in the same browser.'
    : 'If you just verified your email, sign in below. Otherwise, reopen the confirmation link in the browser you used to sign up.')
  return NextResponse.redirect(fallback)
}
