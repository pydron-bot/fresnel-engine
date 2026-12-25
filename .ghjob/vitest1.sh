#!/bin/bash
npx vitest run --shard=1/2 > /tmp/scratch/v1.log 2>&1; c=$?; grep -E "FAIL|×|Tests |Test Files" /tmp/scratch/v1.log | head -60; exit $c
