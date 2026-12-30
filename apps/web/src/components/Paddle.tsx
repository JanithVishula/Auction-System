interface PaddleProps {
  name: string;
  raised?: boolean;
}

/** A bidder's paddle. Decoration only: the name is always written elsewhere too. */
export function Paddle({ name, raised = false }: PaddleProps) {
  const size = name.length > 24 ? 'text-xl' : name.length > 10 ? 'text-3xl' : 'text-5xl';
  return (
    <div
      aria-hidden="true"
      className={`flex w-72 origin-bottom flex-col items-center transition-transform duration-500 ease-out motion-reduce:transition-none ${
        raised ? '-translate-y-6 rotate-2' : '-rotate-6'
      }`}
    >
      <div className="relative z-10 flex h-56 w-full items-center justify-center rounded-[2.5rem] bg-paddle p-6 shadow-[0_6px_0_var(--color-paddle-shade)]">
        <span
          className={`${size} line-clamp-4 text-center leading-tight font-extrabold wrap-anywhere [font-stretch:115%]`}
        >
          {name}
        </span>
      </div>
      <div className="h-36 w-12 rounded-b-2xl bg-paddle-shade" />
    </div>
  );
}
