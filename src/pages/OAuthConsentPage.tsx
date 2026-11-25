import { useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authClient } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { descreverEscopos } from '@/lib/escoposOAuth';

// Consentimento do conector MCP (docs/MCP.md). O /api/auth/oauth2/authorize
// manda para cá com a query assinada (client_id, scope, sig...). Autorizar ou
// negar chama /oauth2/consent; o oauthProviderClient leva a query junto e o
// authClient segue o redirect de volta ao cliente (o Claude).

interface ClientePublico {
  client_id: string;
  client_name?: string;
  client_uri?: string;
}

const host = (url?: string) => {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
};

export default function OAuthConsentPage() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [params] = useSearchParams();
  const clientId = params.get('client_id') ?? '';
  const escopos = (params.get('scope') ?? '').split(' ').filter(Boolean);
  const [enviando, setEnviando] = useState<'sim' | 'nao' | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const { data: cliente, isLoading } = useQuery({
    queryKey: ['oauth-public-client', clientId],
    queryFn: async () => {
      const res = await fetch(`/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Aplicativo não encontrado');
      return (await res.json()) as ClientePublico;
    },
    enabled: !!user && !!clientId,
    retry: false,
  });

  if (loading) return null;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;

  // Nome e site vêm do próprio cliente (autodeclarados): só texto, sem logo de fora.
  const nome = cliente?.client_name || 'Um aplicativo';
  const site = host(cliente?.client_uri);

  const responder = async (accept: boolean) => {
    setEnviando(accept ? 'sim' : 'nao');
    setErro(null);
    // $fetch passa pelos plugins do authClient: o oauthProviderClient põe a
    // oauth_query no corpo e o redirectPlugin segue a URL que o servidor devolve.
    const { error } = await authClient.$fetch('/oauth2/consent', { method: 'POST', body: { accept } });
    if (error) {
      setErro((error as { message?: string }).message || 'Não deu para concluir. Volte ao Claude e tente conectar de novo.');
      setEnviando(null);
    }
    // Sem erro, o authClient já está levando o navegador de volta ao aplicativo.
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4">
            <BrandLogo variant="horizontal" className="mx-auto h-12 w-auto" />
          </div>
          <CardTitle className="text-xl">
            {isLoading ? 'Carregando…' : <>{nome} quer acessar o CRM</>}
          </CardTitle>
          <CardDescription>
            Como <strong className="text-foreground">{user.email}</strong>
            {site && <> · {site}</>}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Se você autorizar, ele vai poder:</p>
          <ul className="space-y-2">
            {descreverEscopos(escopos).map((linha) => (
              <li key={linha} className="flex gap-2 text-sm">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{linha}</span>
              </li>
            ))}
          </ul>
          <p className="flex gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Ele enxerga só o que você enxerga, nas organizações de que você faz parte. Para desconectar, use
              {' '}<strong>Conexões</strong> no menu do seu usuário.
            </span>
          </p>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button variant="outline" className="flex-1" disabled={!!enviando} onClick={() => responder(false)}>
            {enviando === 'nao' ? 'Negando…' : 'Negar'}
          </Button>
          <Button className="flex-1" disabled={!!enviando || isLoading} onClick={() => responder(true)}>
            {enviando === 'sim' ? 'Autorizando…' : 'Autorizar'}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
