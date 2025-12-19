import { Injectable, Logger } from '@nestjs/common';

export interface StreamingMetrics {
	totalTranscodes: number;
	activeTranscodes: number;
	totalErrors: number;
	averageTranscodeDuration: number;
	formatCounts: Record<string, number>;
	errorReasons: Record<string, number>;
}

interface TranscodeSession {
	startTime: number;
	format: string;
	userId?: string;
	movieId: string;
}

@Injectable()
export class StreamingMetricsService {
	private readonly logger = new Logger(StreamingMetricsService.name);

	private totalTranscodes = 0;
	private activeSessions = new Map<string, TranscodeSession>();
	private completedDurations: number[] = [];
	private totalErrors = 0;
	private formatCounts = new Map<string, number>();
	private errorReasons = new Map<string, number>();

	// Keep only last 100 transcode durations for average calculation
	private readonly MAX_DURATION_HISTORY = 100;

	/**
	 * Called when a new transcode session starts
	 */
	startTranscode(sessionId: string, format: string, movieId: string, userId?: string): void {
		this.totalTranscodes++;
		this.activeSessions.set(sessionId, {
			startTime: Date.now(),
			format,
			movieId,
			userId,
		});

		// Track format usage
		const count = this.formatCounts.get(format) || 0;
		this.formatCounts.set(format, count + 1);

		this.logger.debug(
			`Transcode started: session=${sessionId} format=${format} ` +
			`active=${this.activeSessions.size} total=${this.totalTranscodes}`,
		);
	}

	/**
	 * Called when a transcode session completes successfully
	 */
	endTranscode(sessionId: string): void {
		const session = this.activeSessions.get(sessionId);
		if (!session) {
			this.logger.warn(`Attempted to end unknown transcode session: ${sessionId}`);
			return;
		}

		const duration = Date.now() - session.startTime;
		this.completedDurations.push(duration);

		// Keep only recent history
		if (this.completedDurations.length > this.MAX_DURATION_HISTORY) {
			this.completedDurations.shift();
		}

		this.activeSessions.delete(sessionId);

		this.logger.log(
			`Transcode completed: session=${sessionId} duration=${(duration / 1000).toFixed(1)}s ` +
			`format=${session.format} active=${this.activeSessions.size}`,
		);
	}

	/**
	 * Called when a transcode session fails
	 */
	recordError(sessionId: string, reason: string): void {
		this.totalErrors++;

		const count = this.errorReasons.get(reason) || 0;
		this.errorReasons.set(reason, count + 1);

		const session = this.activeSessions.get(sessionId);
		if (session) {
			this.activeSessions.delete(sessionId);
		}

		this.logger.error(
			`Transcode error: session=${sessionId} reason=${reason} ` +
			`errors=${this.totalErrors} active=${this.activeSessions.size}`,
		);
	}

	/**
	 * Get current metrics snapshot
	 */
	getMetrics(): StreamingMetrics {
		const avgDuration = this.completedDurations.length > 0
			? this.completedDurations.reduce((a, b) => a + b, 0) / this.completedDurations.length
			: 0;

		return {
			totalTranscodes: this.totalTranscodes,
			activeTranscodes: this.activeSessions.size,
			totalErrors: this.totalErrors,
			averageTranscodeDuration: Math.round(avgDuration),
			formatCounts: Object.fromEntries(this.formatCounts),
			errorReasons: Object.fromEntries(this.errorReasons),
		};
	}

	/**
	 * Reset all metrics (useful for testing)
	 */
	reset(): void {
		this.totalTranscodes = 0;
		this.activeSessions.clear();
		this.completedDurations = [];
		this.totalErrors = 0;
		this.formatCounts.clear();
		this.errorReasons.clear();
		this.logger.log('Metrics reset');
	}

	/**
	 * Get detailed info about active sessions (for debugging)
	 */
	getActiveSessions(): Array<TranscodeSession & { sessionId: string; durationMs: number }> {
		const now = Date.now();
		return Array.from(this.activeSessions.entries()).map(([sessionId, session]) => ({
			sessionId,
			...session,
			durationMs: now - session.startTime,
		}));
	}
}
