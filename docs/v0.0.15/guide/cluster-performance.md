---
description: Cluster integration coverage, migration verification, and a repeated Windows performance comparison.
---

# Cluster integration and performance

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Choose a worker count using measurements of your application. Cluster adds a primary process and a separate application, connection pool, and memory footprint per worker. More workers can improve CPU throughput, while I/O, upstream capacity, client capacity, and connection distribution can limit gains.

## Integration coverage

The v0.0.12 cluster implementation was exercised on Windows with Node.js v24.15.0. Regression coverage includes single-process and cluster startup, configuration precedence, primary and worker hooks, worker replacement, restart limits, draining, cleanup failures, development reload, rollback, queued edits, and startup diagnostics. TypeScript, JavaScript ESM, and CommonJS fixtures run through development and built production paths.

Additional CLI integration cases run `dev` and `build` followed by `start` with cluster disabled, one worker, and four workers. Each case serves two named virtual hosts and a fallback host on one port. Ninety-six fresh client connections verify host selection and observe serving PIDs. The local `@minahasa.js/http-proxy` plugin handles HTTP uploads, duplicate and encoded query values, authentication middleware, and WebSocket upgrades through both named hosts. WebSocket checks cover subprotocol negotiation, initial upstream bytes, and client frames reaching the upstream. Temporary clients, listeners, and worker processes are closed after testing.

Migration verification starts with the local v0.0.11 package archive and an existing plain configuration. The same TypeScript, ESM, and CommonJS applications then ran against the v0.0.12 implementation with that object, followed by `defineConfig()` with identical options. Each stage verifies the same configured port, route response, trusted forwarded address, and single serving process through `dev` and `build/start`. Cluster remains disabled throughout this migration check. See [Migration from v0.0.11 to v0.0.12](/v0.0.12/guide/migration-from-v0-0-11-to-v0-0-12.md).

The baseline archive SHA-256 is `b59f60b0227cff235c174f1a7757adba49aa342ddedede09e3f48e4103f783753e`. It was a local package artifact, without an independent registry provenance check. The proxy plugin was the local version `0.0.0` checkout used by the repository example.

Windows signal-handler tests invoke `process.emit()` for SIGINT/SIGTERM. Native Linux signals and Linux cluster scheduling have not been verified by this run. Database pools and singleton jobs use local lifecycle fixtures, without an external database or cron service.

Two exploratory benchmark attempts ended with a child-process exit before completing the comparison. One reported native Windows status `3221226505` (`0xC0000409`) without JavaScript diagnostics. Those incomplete attempts are excluded from the final tables. Their process exits are separate from the request-error metric, which covers completed measurement windows. The final 36-sample default comparison and 12-sample round-robin experiment completed with successful shutdown checks.

An independent exit-after-fetch reproducer, without importing Minahasa, triggered the known Node.js/libuv `UV_HANDLE_CLOSING` assertion in 30 of 30 runs on v24.15.0. The same probe passed 30 of 30 runs on the already available v24.24.0 runtime. A simpler probe of 200 minimal forks also passed on v24.15.0. The status alone does not establish that every exploratory process exit had this cause, but the isolated runtime failure is reproducible. Node.js includes the upstream fix in [v24.20.0](https://nodejs.org/en/blog/release/v24.20.0), from [nodejs/node#61999](https://github.com/nodejs/node/pull/61999). Use a patched Node.js runtime on Windows and repeat your workload there. The benchmark tables below retain their original v24.15.0 measurements.

## Measurement setup

The comparison uses the production bootstrap shared by `minahasa start`, with compiled ESM application and configuration files. Integration tests separately exercise the actual CLI. No CPU detection override is used for the benchmark.

| Setting        | Value                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------- |
| Machine        | Intel Core i3-12100F, 8 logical CPUs, approximately 16 GiB RAM                                  |
| Runtime        | Windows x64, Node.js v24.15.0                                                                   |
| Modes          | Single process, cluster with 1 worker, cluster with 4 workers, `auto` with 8 workers            |
| Traffic        | HTTP/1.1 over loopback, Host `alpha.test`, 64 concurrent keep-alive requests, no pipelining     |
| Repetitions    | 3 per workload and mode, rotating mode order across repetitions                                 |
| Timing         | 1-second warmup, then a separate 3-second measurement per fresh server                          |
| CPU workload   | Synchronous `pbkdf2Sync('password', 'salt', 8000, 32, 'sha256')`, followed by a 2-byte response |
| I/O workload   | A 10 ms timer, followed by a 2-byte response                                                    |
| Proxy workload | A fixed 1 KiB response from the same separate upstream process throughout the comparison        |
| Upstream pool  | HTTP keep-alive agent, maximum 64 sockets per worker                                            |

The client, upstream, and Minahasa processes share the machine. Assistant builds and regression tests are stopped during measurement. The measurement is a short local sample with normal operating-system and background-process variation.

For each mode, start a fresh production server, warm it, and collect a baseline CPU/RSS snapshot for the primary and all workers. Run 64 closed client loops for three seconds. Each loop sends its next request after the prior response completes. Stop issuing requests at the deadline and wait for in-flight responses before computing elapsed time. Validate status and body size, collect per-request latency, and record the serving PID. Sample aggregate RSS every 500 ms. Collect the final CPU/RSS snapshot, shut down the server gracefully, and verify every recorded server PID has exited before the next run.

Report successful requests divided by actual client elapsed seconds, p95 over completed request latencies, and errors as a percentage of all completed attempts. CPU is the sum of `process.cpuUsage()` deltas across Minahasa processes divided by the surrounding measurement wall time. **100% CPU means one logical CPU**, so the eight-CPU machine has a theoretical aggregate ceiling of 800%. Memory is the maximum sampled sum of process RSS, including the primary. RSS sums can count shared pages more than once. Client and upstream CPU/RSS are excluded from server totals. Peaks between samples can be missed.

## Results

Measured on 17 December 2026 using the pre-release v0.0.12 runtime at commit `9755395`. The default comparison contains 36 samples and the separate round-robin CPU experiment contains 12. Each table entry is the median of three runs, including the median of the three per-run p95 values and the median of the sampled RSS peaks. Throughput ranges show the minimum and maximum across those runs. All completed samples have zero request errors.

### Default Windows scheduling

The primary reported Node.js `SCHED_NONE` in every default run.

| Workload | Mode      | Requests/s, median (range) | p95 ms | Server CPU % | Peak total RSS MiB | Error % | Serving workers |
| -------- | --------- | -------------------------- | ------ | ------------ | ------------------ | ------- | --------------- |
| CPU      | Single    | 747 (683–780)              | 97.17  | 95.4         | 94.4               | 0.0     | 1               |
| CPU      | Cluster 1 | 783 (775–787)              | 85.97  | 96.8         | 155.1              | 0.0     | 1               |
| CPU      | Cluster 4 | 769 (745–783)              | 88.76  | 94.9         | 347.4              | 0.0     | 1               |
| CPU      | Auto (8)  | 759 (748–788)              | 90.29  | 98.8         | 604.1              | 0.0     | 1               |
| IO       | Single    | 5,386 (5,370–5,404)        | 13.68  | 36.4         | 187.7              | 0.0     | 1               |
| IO       | Cluster 1 | 5,432 (5,409–5,433)        | 13.70  | 32.8         | 248.2              | 0.0     | 1               |
| IO       | Cluster 4 | 5,451 (5,426–5,505)        | 13.64  | 37.3         | 441.8              | 0.0     | 1               |
| IO       | Auto (8)  | 5,411 (5,403–5,479)        | 13.68  | 40.8         | 698.2              | 0.0     | 1               |
| Proxy    | Single    | 6,672 (6,550–7,057)        | 13.89  | 103.0        | 194.4              | 0.0     | 1               |
| Proxy    | Cluster 1 | 7,042 (6,998–7,270)        | 12.70  | 107.5        | 254.4              | 0.0     | 1               |
| Proxy    | Cluster 4 | 6,948 (6,897–7,252)        | 12.10  | 106.1        | 447.4              | 0.0     | 1               |
| Proxy    | Auto (8)  | 7,258 (7,114–9,750)        | 12.70  | 111.6        | 706.5              | 0.0     | 1–3             |

The CPU workload used one serving worker per measured run even with four or eight workers available. Those extra processes increased memory without distributing CPU work. I/O and proxy results also depend on connection distribution and shared-machine limits. Small throughput differences should not be interpreted as a reliable gain.

The final default set had no lower throughput median than single-process mode, but individual runs did regress. The largest matched-repetition decline was -1.5% for Cluster 4 on proxy in repetition 2. The throughput ranges show run-to-run variation. More workers did not produce a consistent improvement under this default Windows connection pattern.

### Separate round-robin CPU experiment

A separate experiment set Node.js `NODE_CLUSTER_SCHED_POLICY=rr` before starting the parent process. The primary reported `SCHED_RR`, and all four or eight serving workers appeared in the measured responses. Application code, workload, concurrency, warmup, measurement duration, and three repetitions were unchanged. This experiment only measured the CPU workload.

| Workload | Mode      | Requests/s, median (range) | p95 ms | Server CPU % | Peak total RSS MiB | Error % | Serving workers |
| -------- | --------- | -------------------------- | ------ | ------------ | ------------------ | ------- | --------------- |
| CPU      | Single    | 774 (762–782)              | 85.76  | 95.2         | 93.9               | 0.0     | 1               |
| CPU      | Cluster 1 | 776 (776–781)              | 85.70  | 96.4         | 151.8              | 0.0     | 1               |
| CPU      | Cluster 4 | 2,377 (2,044–2,506)        | 31.26  | 380.9        | 392.0              | 0.0     | 4               |
| CPU      | Auto (8)  | 3,468 (3,426–3,547)        | 31.43  | 639.8        | 683.7              | 0.0     | 8               |

With distributed connections, the median CPU throughput was 3.07 times the round-robin single-process baseline with four workers and 4.48 times with eight workers. Aggregate CPU and total memory increased. These results demonstrate the effect of distribution for this workload; they do not establish equivalent gains for database work, proxy traffic, or production workloads.

For a Windows deployment experiment, set the Node.js policy before starting a fresh CLI process, for example in PowerShell:

```powershell
$env:NODE_CLUSTER_SCHED_POLICY = 'rr'
minahasa start --workers 4
```

This is a Node.js environment setting. Minahasa retains Node.js scheduling defaults unless the environment overrides them. Changing the variable requires restarting the CLI.

## Repeating the comparison

Build the same application for every mode, keep host, port, concurrency, work, response size, and upstream fixed, and start a new server for every sample. Omit `cluster` and `--workers` for the single-process baseline. The corresponding CLI starts are:

```sh
minahasa build
minahasa start
minahasa start --workers 1
minahasa start --workers 4
minahasa start --workers auto
```

Run those starts sequentially and stop each one before the next. Repeat all combinations rather than selecting the best run. Measure longer on the deployment OS and representative hardware before choosing a production worker count. Include real database pool budgets, upstream limits, request costs, connection reuse, and a separate load-generator machine when evaluating capacity.

Keep-alive requests on one connection stay with its serving worker. Check distribution with many connections and record serving PIDs. A single persistent client connection cannot demonstrate use of every worker. The default comparison retains Node.js scheduling defaults; the separate CPU experiment explicitly uses round-robin.

See [CLI cluster configuration](./configuration.md#cli-cluster-configuration) and [Server Lifecycle & Events](./server-lifecycle.md) for worker selection and resource ownership.
