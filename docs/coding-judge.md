# Coding judge

The interview room sends **Run examples** and **Submit solution** to a PostgreSQL queue. A worker compiles and grades the code and writes the verdict back to the same database. The browser talks only to InterviewFlow.

## Run on a server

1. On an always-on Linux host, install Docker Engine with Compose, enable Docker at boot, and check out the same revision as the web app. The worker controls the Docker daemon through its socket. Use a dedicated judge host or VM for production. Applicant programs run in separate containers without access to that socket. [Docker daemon access](https://docs.docker.com/engine/security/protect-access/)
2. Apply all current InterviewFlow migrations to the app's database. In an administrator's `psql` session on that database, create a login for this worker and set its password when prompted.

   ```sql
   CREATE ROLE interviewflow_judge_worker LOGIN IN ROLE interviewflow_judge;
   \password interviewflow_judge_worker
   ```

3. Create an operator-only file such as `/etc/interviewflow/judge.env` (mode `0600`). Use the database hostname reachable from the container, URL-encode the password, and set the numeric socket group using `stat -c '%g' /var/run/docker.sock` on Linux.

   ```dotenv
   JUDGE_DATABASE_URL=postgresql://interviewflow_judge_worker:URL_ENCODED_PASSWORD@db.example.org:5432/postgres?sslmode=verify-full
   DOCKER_SOCKET_GID=123
   ```

   Verified TLS is the default. If the database uses a private CA, mount its certificate read-only into the worker with a Compose override and add `sslrootcert=/path/in/container/ca.pem` to the connection query. For a database on a trusted, same-host Docker network, set `JUDGE_NETWORK` to the existing network name, use the database container's DNS name, and specify `sslmode=disable` if the database runs without TLS. For a nonstandard socket path, set `JUDGE_DOCKER_SOCKET` to the host path and use its group ID.

4. Stop any existing worker for this database after its current run finishes. From the repository root, start the service and check its status.

   ```sh
   docker compose --env-file /etc/interviewflow/judge.env -f compose.judge.yaml up -d --build --wait --wait-timeout 660
   docker compose --env-file /etc/interviewflow/judge.env -f compose.judge.yaml ps
   ```

   The worker pulls the pinned GCC, Python and Java images on first use and becomes healthy after it acquires the database lease. It publishes no ports. Docker restarts it after a process exit or host reboot unless an operator has stopped it. To inspect startup, use `logs --tail 30 judge` in place of `ps`. Repeat the start command after checking out a new release.

5. Verify from a released interview question. As the applicant, run a correct solution against the examples and submit it. As the assigned reviewer, open the submission and confirm the verdict. Once the web app, database and judge are hosted, this flow works with the developer laptop powered off.

For local Compose testing with Supabase CLI, use its Docker network and database container name in an ignored `.env.judge.local` file and pass `--env-file .env.judge.local` to the same commands. If you reset the local database, recreate the worker login and update its password in the file.

## Run in a local terminal

After starting local Supabase and generating `.env.local` with `pnpm local:env`, pull the three runtime images once. An existing database needs the current migrations (`pnpm exec supabase migration up --local`). Keep `pnpm dev` running in the app terminal and start the worker in a second terminal.

```sh
docker pull gcc:14.2.0@sha256:b99b86a28812b1e6453a231a947dc43d76fe192788a12f344a9b568bf9f5d24c
docker pull python:3.13-slim-bookworm@sha256:a5a7017efc5969e00ae2b91c8eb0631049a569652aa4ffc4501769049ae45c72
docker pull eclipse-temurin:21-jdk-jammy@sha256:b2711c65970c1227197c29c46e669bfdbb137524e9da0e664703a140ec25a040
pnpm judge:start
```

Wait for **C++20, Python 3 and Java coding judge online**. The worker uses the local PostgreSQL connection from `.env.local` and a local Docker socket. The pinned images support Apple Silicon and x86-64 Linux containers: G++ 14.2.0, Python 3.13, and Eclipse Temurin JDK 21. Questions can offer a standalone program or a `Solution` method in each configured language.

## Running an interview

1. In the application's **Interview** section, the lead or assigned reviewer opens **Add a coding question**. Select a bank version or create a question in the room. Each assignment freezes its statement, language starters, drivers and cases.
2. The applicant signs in, opens the application, and selects **Enter interview room**. Staff see when the applicant first joins.
3. Select **Release question** beside each prepared question when it is time to start. The applicant's room updates automatically. Staff can add and release more questions during the interview.
4. The applicant can switch questions, run examples, and submit. Local drafts are scoped to the account, interview, question and language. Staff can review each question's submissions alongside the evaluation.

### Import from LeetCode

In the bank or room editor, open **Import from LeetCode**. Paste problem text beginning with its title and numbered examples, and paste the matching language starter. The file picker also accepts this text or LeetCode question JSON containing `title`, HTML `content` and language entries in `codeSnippets`. Import into the editor, review the test cases and grading settings, then save. Staff supply any private grading cases.

The generated driver calls a single `Solution` method with a JSON array of arguments. C++ supports numbers, booleans, strings, characters, vectors, linked lists and binary trees. Python and Java support common scalar and array/list arguments. For void methods it reads back the first argument. Questions with a custom interface or special answer rule need a suitable driver and expected outputs. Staff can edit each language’s driver and choose ordered, unordered outer-array or recursively unordered JSON comparison under **Grading settings**.

### Working offline

On the laptop, download **Work offline → Download offline kit** after release. Extract it, edit the selected `solution.cpp`, `solution.py`, or `Main.java`, and run `node check.mjs` with Node.js 22+ and that language’s local toolchain (C++20, Python 3, or JDK 21+). The download includes the current source, prompt and visible examples. After reconnecting, load the source file for the selected language and choose **Submit solution** for the recorded grade.

## Grading

**Run examples** grades the assigned question’s visible cases. **Submit solution** grades all examples, then all private cases. For text questions, final newlines, trailing whitespace on each line, and CRLF versus LF are ignored. Leading whitespace, internal spacing, line order and letter case matter.

| Verdict       | Meaning                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| Pass          | Every graded output matched.                                                      |
| Wrong answer  | The program exited successfully and its output differed.                          |
| Compile error | Compilation failed or exceeded the compiler output or file-size limit.            |
| Runtime error | The program failed, was killed by a resource limit, or exceeded the output limit. |
| Timeout       | Compilation, a case, or the run's three-minute budget expired.                    |

The overall verdict uses the first failing case in grading order. At the batch deadline the judge stops starting new cases and returns a timeout with the cases already graded. Example feedback includes expected and actual output. Actual output, compiler feedback, and visible-case runtime diagnostics are displayed up to 4,096 characters. Private-case stdout, stderr and diagnostics are omitted. Each private case returns its index and verdict. Compiler diagnostics come from compiling the submitted source before any case input is supplied.

## Execution and recovery

The worker claims one job at a time from PostgreSQL. It prepares up to 64 KiB of submitted source in a fresh container, transfers the executable, checked Python source, or Java JAR through a pipe and starts a fresh container for every case. C++ uses `g++ -std=c++20 -O2`; Python uses `compile` for syntax validation and `python3 -B` for execution; Java uses `javac` and runs `Main` with a 48 MiB heap, 256 KiB thread stacks, one active processor and Serial GC. With a driver, Python executes the source and driver as separately compiled modules in one scope, with common typing, collection, algorithm and math imports available. Java compiles `Solution.java`, the driver’s `Main.java`, and the shared JSON adapter; standalone Java uses `Main.java`. Each container has its own writable temporary filesystem, a read-only image, a non-root user, all capabilities dropped, privilege escalation disabled, Docker's default seccomp profile, and networking and Docker logging disabled. The containers receive neither database credentials nor host mounts.

| Limit                          | Compiler                                        | Each case                        |
| ------------------------------ | ----------------------------------------------- | -------------------------------- |
| Wall time inside the container | 12 seconds                                      | 2 seconds                        |
| Memory, including tmpfs        | 512 MiB                                         | 128 MiB                          |
| Writable temporary space       | 96 MiB                                          | 16 MiB                           |
| CPU / processes / open files   | 1 CPU / 32 / 64                                 | 1 CPU / 32 / 64                  |
| Output                         | 2 MiB executable/source/JAR, 32 KiB diagnostics | 32 KiB each of stdout and stderr |

Docker removes each finished container. The worker force-removes containers that exceed its outer deadline or output cap. Code, inputs and runtime streams are never written to worker logs.

An active candidate can have one pending attempt per assignment. Repeating the pending request with the same mode and source returns its ID. Each new attempt binds the selected language, submitted source and result to the immutable question snapshot. Reads, worker claims and result publication check assignment access. Application erasure cascades through the assignment to its coding attempts.

When the judge goes offline its lease expires within 12 seconds. An unclaimed job expires after 90 seconds. Start the judge again and retry. A completed run remains readable by authorized callers. Candidates can access runs while their interview is editable. The assigned interviewer and authorized team leads and owners can read submissions alongside the evaluation.

## Local verification

```sh
pnpm test:judge
CODING_JUDGE_TEST_DOCKER=1 pnpm test:integration
```

The first command inspects both Docker configurations and grades C++, Python and Java fixtures for all five verdicts, output limits, private result redaction, visible runtime diagnostics, per-case isolation and recovery after failure. The second runs the database integration suite with a real compilation from an authorized queued submission. It checks retries, access by other applicants and staff, runner outages, assignment closure and application erasure.
