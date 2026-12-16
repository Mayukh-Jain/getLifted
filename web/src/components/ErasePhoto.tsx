import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../lib/authContext";

export function ErasePhoto({path, onErased}: {path:string; onErased?: () => void}) {
  const {api,user} = useAuth();
  const cache = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.deletePhoto(path),
    onSuccess: () => {
      onErased?.();
      void cache.invalidateQueries({queryKey:["meals",user?.id]});
    },
  });
  return <details className="text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-bold">Delete stored photo</summary>
    <p>This permanently removes this image from all your meal entries. Your logged foods stay.</p>
    <button type="button" className="min-h-11 rounded-xl bg-coral px-3 font-bold text-ink" disabled={remove.isPending || remove.isSuccess} onClick={() => remove.mutate()}>
      {remove.isSuccess ? "Photo removed" : "Permanently delete photo"}
    </button>
    {remove.isError && <p role="alert">Couldn’t erase the image. Try again.</p>}
  </details>;
}
