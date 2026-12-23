import dynamic from 'next/dynamic';

export const SignalChart = dynamic(() => import('./SignalChart'), { ssr: false });
export const ReplayChart = dynamic(() => import('./ReplayChart'), { ssr: false });
