import { PageTitle } from '@/components/common/PageTitle';
import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { scanTicket } from '../api/ticketsApi';
import { Admitted, Checking, NotAdmitted } from '../components/ScanResult';

/**
 * For theatre staff at the door (S11-03). A handheld scanner types the code and presses Enter, so
 * the field takes the focus back after every scan.
 */
export function ScanPage() {
  const input = useRef(null);
  const scan = useMutation({
    mutationFn: scanTicket,
    retry: false,
    onSettled: () => input.current?.focus(),
  });

  const onSubmit = (event) => {
    event.preventDefault();
    const token = input.current.value.trim();
    if (!token || scan.isPending) return;
    scan.mutate(token);
    input.current.value = '';
  };

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <PageTitle>Scan tickets</PageTitle>
      <h1 className="type-page">Scan tickets</h1>
      <form onSubmit={onSubmit} className="space-y-2">
        <Label htmlFor="ticket-code">Ticket code</Label>
        <div className="flex gap-2">
          {/* Read-only while checking: a code scanned now would be mixed with the next one. */}
          <Input
            id="ticket-code"
            ref={input}
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={scan.isPending}
            aria-describedby="ticket-code-hint"
            className="h-12 font-mono text-lg pointer-coarse:h-12"
          />
          <Button type="submit" size="lg" disabled={scan.isPending}>
            Check
          </Button>
        </div>
        <p id="ticket-code-hint" className="text-sm text-muted-foreground">
          Scan the QR code. If it does not scan, type the code shown under it on the ticket.
        </p>
      </form>
      {scan.isPending && <Checking />}
      {scan.isError && <NotAdmitted error={scan.error} />}
      {scan.isSuccess && <Admitted admission={scan.data} />}
    </section>
  );
}
