import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { destinoSeguro, emFluxoOAuth } from '@/lib/destino';

export function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const invite = searchParams.get('invite');

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (user && !emFluxoOAuth(searchParams)) return <Navigate to={invite ? `/invite/${invite}` : destinoSeguro(searchParams.get('next'))} replace />;
  return <>{children}</>;
}
