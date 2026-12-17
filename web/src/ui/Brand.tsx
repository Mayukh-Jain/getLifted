export function Brand({plain = false}: {plain?: boolean}) {
  return <>
    {plain ? <svg width="36" height="36" viewBox="0 0 80 80" aria-hidden="true">
      <use href="/lifted.svg#mark" />
    </svg> : <img src="/lifted.svg" alt="" width="36" height="36" />}
    getLifted
  </>;
}
