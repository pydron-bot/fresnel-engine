#!/bin/bash
npx vitest run --shard=2/2 > /tmp/scratch/v2.log 2>&1; c=$?; grep -E "FAIL|×|Tests |Test Files" /tmp/scratch/v2.log | head -60; exit $c
