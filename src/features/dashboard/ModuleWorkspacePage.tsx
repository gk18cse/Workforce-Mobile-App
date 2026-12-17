import { ArrowLeft, Layers } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { useAuth } from '../auth/useAuth';

interface ModuleWorkspacePageProps {
  title: string;
  description: string;
  endpointSummary: string;
}

export function ModuleWorkspacePage({
  title,
  description,
  endpointSummary,
}: ModuleWorkspacePageProps) {
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <Card className="max-w-2xl">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <CardTitle>{title}</CardTitle>
            <Badge variant="brand">Phase 8 Module</Badge>
            {user && <Badge variant="neutral">{user.role}</Badge>}
          </div>
          <CardDescription>{description}</CardDescription>
        </div>
        <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
          <Layers className="w-5 h-5" aria-hidden="true" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-xs text-muted-foreground">
        <p>
          Full interactive management screens for <strong className="text-foreground">{title}</strong>{' '}
          are scheduled in Phase 8. In Phase 7, live summary metrics and previews for this domain
          are surfaced directly in your role dashboard via{' '}
          <code className="font-mono text-foreground">{endpointSummary}</code>.
        </p>
        <Button variant="primary" size="sm" onClick={() => navigate('/dashboard')}>
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Dashboard
        </Button>
      </CardContent>
    </Card>
  );
}

export default ModuleWorkspacePage;
