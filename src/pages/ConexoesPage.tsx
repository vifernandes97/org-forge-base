import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { PlugZap } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { podeEscrever } from '@/lib/escoposOAuth';

// Conexões do usuário com o conector MCP (docs/MCP.md, server/conexoes.ts).
// É de quem conectou, não da organização: por isso fica no menu do usuário.

interface Conexao {
  id: string;
  client_id: string;
  nome: string | null;
  site: string | null;
  escopos: string[];
  criada_em: string;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data as T;
}

const MCP_URL = `${window.location.origin}/mcp`;

export default function ConexoesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['conexoes'],
    queryFn: () => pedir<Conexao[]>('/api/conta/conexoes'),
  });
  const desconectar = useMutation({
    mutationFn: (id: string) => pedir(`/api/conta/conexoes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Desconectado');
      qc.invalidateQueries({ queryKey: ['conexoes'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><PlugZap className="h-6 w-6" /> Conexões</h1>
        <p className="text-muted-foreground">Aplicativos, como o Claude, que você autorizou a usar o CRM com o seu login.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conectar o Claude</CardTitle>
          <CardDescription>
            No Claude, vá em Configurações → Conectores → Adicionar conector personalizado e cole este endereço.
            Ele vai abrir esta tela de login para você autorizar.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <code className="rounded bg-muted px-2 py-1 text-sm">{MCP_URL}</code>
          <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(MCP_URL); toast.success('Endereço copiado'); }}>
            Copiar
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Autorizados</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading && <Skeleton className="h-14 w-full" />}
          {!isLoading && !data?.length && <p className="text-sm text-muted-foreground">Nenhum aplicativo conectado.</p>}
          {data?.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-medium">
                  {c.nome || 'Aplicativo sem nome'}
                  <Badge variant={podeEscrever(c.escopos) ? 'default' : 'secondary'}>
                    {podeEscrever(c.escopos) ? 'Lê e altera' : 'Só leitura'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {c.site && <>{c.site} · </>}Conectado em {format(new Date(c.criada_em), "d 'de' MMM 'de' yyyy", { locale: ptBR })}
                </p>
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="outline" className="text-destructive">Desconectar</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Desconectar {c.nome || 'este aplicativo'}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Ele perde o acesso ao CRM na hora. Para usar de novo, é preciso conectar e autorizar outra vez.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction onClick={() => desconectar.mutate(c.id)}>Desconectar</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
