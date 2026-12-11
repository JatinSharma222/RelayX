import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError, type DeviceSession } from "@/lib/api";
import { describeDevice } from "@/lib/describe-device";
import { fullTimestamp, lastSeenLabel } from "@/lib/time";

const devicesKey = ["devices"] as const;

/** Where you're signed in, with a way to sign out the other places. */
export function DevicesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const devices = useQuery({ queryKey: devicesKey, queryFn: api.devices, enabled: open, staleTime: 0 });
  const others = devices.data?.filter((device) => !device.current).length ?? 0;

  const signOutOthers = useMutation({
    mutationFn: api.signOutOtherDevices,
    onSettled: () => queryClient.invalidateQueries({ queryKey: devicesKey }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">Signed-in devices</DialogTitle>
          <DialogDescription>Don't recognise one? Sign it out. It loses access right away.</DialogDescription>
        </DialogHeader>

        {devices.isPending ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : devices.isError ? (
          <div className="py-4 text-center text-sm text-muted-foreground">
            <p>Couldn't load your devices.</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => void devices.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <ul className="-mx-1 max-h-[min(22rem,50vh)] space-y-0.5 overflow-y-auto px-1">
            {devices.data.map((device) => (
              <DeviceRow key={device.id} device={device} />
            ))}
          </ul>
        )}

        {signOutOthers.error && <p className="text-sm text-destructive">{message(signOutOthers.error)}</p>}

        {others > 0 && (
          <DialogFooter>
            <Button variant="destructive" onClick={() => signOutOthers.mutate()} disabled={signOutOthers.isPending}>
              {signOutOthers.isPending && <Spinner />}
              Sign out all other devices
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeviceRow({ device }: { device: DeviceSession }) {
  const queryClient = useQueryClient();
  const { name, mobile } = describeDevice(device.userAgent);
  const Icon = mobile ? Smartphone : Monitor;

  const signOut = useMutation({
    mutationFn: () => api.signOutDevice(device.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: devicesKey }),
  });

  return (
    <li className="flex items-center gap-3 rounded-xl py-2">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground" title={`Signed in ${fullTimestamp(device.createdAt)}`}>
          {device.current ? "This device" : `Last active ${lastSeenLabel(device.lastUsedAt)}`}
        </span>
        {signOut.error && <span className="block text-xs text-destructive">{message(signOut.error)}</span>}
      </span>
      {!device.current && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => signOut.mutate()}
          disabled={signOut.isPending}
          aria-label={`Sign out ${name}`}
        >
          {signOut.isPending && <Spinner />}
          Sign out
        </Button>
      )}
    </li>
  );
}

function message(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong.";
}
