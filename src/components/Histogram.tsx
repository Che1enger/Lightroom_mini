const COLORS = ['#ff5a52', '#2fcf8a', '#4aa8ff'];

/** Гистограмма готового снимка: слева тени, справа света. */
export function Histogram({ bins }: { bins: Float32Array[] }) {
    const top = Math.max(...bins.slice(0, 3).flatMap(channel => [...channel.subarray(1, 63)]), 1);
    return (
        <svg className="bins" viewBox="0 0 64 28" preserveAspectRatio="none" role="img" aria-label="Histogram: shadows on the left, highlights on the right">
            {COLORS.map((color, i) => (
                <path key={color} fill={color} d={`M0,28${[...bins[i]].map((count, x) => `L${x + 0.5},${28 - Math.min(1, Math.sqrt(count / top)) * 26}`).join('')}L64,28Z`} />
            ))}
        </svg>
    );
}
